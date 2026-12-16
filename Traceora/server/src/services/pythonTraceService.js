
const { spawn, execFile } = require("child_process");
const { randomUUID } = require("crypto");

const IMAGE_NAME = "traceora-python-tracer:1.0";

const EXECUTION_TIMEOUT = 5000;
const MAX_RESPONSE_SIZE = 2 * 1024 * 1024;

function executePythonTrace({ code, input = "" }) {
    return new Promise((resolve, reject) => {
        const containerName = `traceora-trace-${randomUUID()}`;

        const dockerArgs = [
            "run",
            "--rm",
            "-i",
            "--name", containerName,

            // Network and filesystem restrictions
            "--network", "none",
            "--read-only",
            "--tmpfs", "/tmp:rw,noexec,nosuid,size=16m",

            // Resource restrictions
            "--memory", "128m",
            "--memory-swap", "128m",
            "--cpus", "0.5",
            "--pids-limit", "32",

            // Linux security restrictions
            "--cap-drop", "ALL",
            "--security-opt", "no-new-privileges",
            "--user", "10001:10001",

            IMAGE_NAME,
        ];

        const docker = spawn("docker", dockerArgs, {
            windowsHide: true,
            stdio: ["pipe", "pipe", "pipe"],
        });

        let stdout = "";
        let stderr = "";
        let settled = false;

        const timer = setTimeout(() => {
            if (settled) return;

            // Stop the actual container, not just the Docker CLI.
            execFile(
                "docker",
                ["kill", containerName],
                { windowsHide: true },
                () => {}
            );

            docker.kill();

            finish(
                new Error("Python tracing timed out after 5 seconds.")
            );
        }, EXECUTION_TIMEOUT);

        function finish(error, result) {
            if (settled) return;

            settled = true;
            clearTimeout(timer);

            if (error) {
                reject(error);
            } else {
                resolve(result);
            }
        }

        docker.stdout.on("data", (chunk) => {
            stdout += chunk.toString();

            if (Buffer.byteLength(stdout, "utf8") > MAX_RESPONSE_SIZE) {
                execFile(
                    "docker",
                    ["kill", containerName],
                    { windowsHide: true },
                    () => {}
                );

                docker.kill();

                finish(new Error("Trace response exceeded the size limit."));
            }
        });

        docker.stderr.on("data", (chunk) => {
            stderr += chunk.toString();

            if (stderr.length > 64000) {
                stderr = stderr.slice(-64000);
            }
        });

        docker.on("error", (error) => {
            const wrappedError = new Error(
                `Could not start Docker: ${error.message}`
            );
            wrappedError.status = 503;

            finish(wrappedError);
        });

        docker.on("close", (exitCode) => {
            if (settled) return;

            if (exitCode !== 0) {
                const error = new Error(
                    stderr.trim() || `Docker exited with code ${exitCode}.`
                );

                error.status = 502;
                return finish(error);
            }

            try {
                const result = JSON.parse(stdout);
                finish(null, result);
            } catch {
                const error = new Error(
                    "The Python tracing engine returned invalid JSON."
                );

                error.status = 502;
                finish(error);
            }
        });

        // Send the user's program to the container through stdin.
        docker.stdin.on("error", () => {
            // The close event will handle the final Docker result.
        });

        docker.stdin.end(
            JSON.stringify({ code, input })
        );
    });
}

module.exports = { executePythonTrace };
