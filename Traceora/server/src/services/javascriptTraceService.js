
const { spawn } = require("child_process");
const { randomUUID } = require("crypto");

const IMAGE_NAME = "traceora-javascript-tracer:1.9";

const EXECUTION_TIMEOUT = 7000;
const MAX_OUTPUT_SIZE = 1024 * 1024;

function executeJavaScriptTrace({ code, input = "" }) {
    return new Promise((resolve, reject) => {
        const containerName = `traceora-js-${randomUUID()}`;

        const dockerArgs = [
            "run",
            "--rm",
            "--name", containerName,
            "-i",
            "--network", "none",
            "--memory", "128m",
            "--memory-swap", "128m",
            "--cpus", "0.5",
            "--pids-limit", "32",
            "--read-only",
            "--tmpfs", "/tmp:rw,noexec,nosuid,size=16m",
            "--cap-drop", "ALL",
            "--security-opt", "no-new-privileges",
            IMAGE_NAME,
        ];

        const child = spawn("docker", dockerArgs, {
            stdio: ["pipe", "pipe", "pipe"],
        });

        let stdout = "";
        let stderr = "";
        let settled = false;
        let outputTooLarge = false;

        const timer = setTimeout(() => {
            if (settled) return;

            settled = true;
            child.kill();

            // Remove the container if the Docker process was interrupted.
            const cleanup = spawn("docker", ["rm", "-f", containerName], {
                stdio: "ignore",
            });

            cleanup.on("error", () => {});

            reject(new Error("JavaScript execution timed out."));
        }, EXECUTION_TIMEOUT);

        function finish(callback, value) {
            if (settled) return;

            settled = true;
            clearTimeout(timer);
            callback(value);
        }

        child.stdout.on("data", (chunk) => {
            if (settled) return;

            stdout += chunk.toString();

            if (Buffer.byteLength(stdout, "utf8") > MAX_OUTPUT_SIZE) {
                outputTooLarge = true;
                child.kill();
                finish(reject, new Error("JavaScript trace output exceeded the size limit."));
            }
        });

        child.stderr.on("data", (chunk) => {
            if (settled) return;

            stderr += chunk.toString();

            if (stderr.length > 10000) {
                stderr = stderr.slice(-10000);
            }
        });

        child.on("error", (error) => {
            finish(reject, error);
        });

        child.on("close", (exitCode) => {
            if (settled) return;

            if (outputTooLarge) {
                finish(reject, new Error("JavaScript trace output exceeded the size limit."));
                return;
            }

            if (exitCode !== 0 && !stdout.trim()) {
                finish(
                    reject,
                    new Error(stderr.trim() || "JavaScript Docker execution failed.")
                );
                return;
            }

            try {
                const result = JSON.parse(stdout);

                finish(resolve, result);
            } catch (error) {
                finish(
                    reject,
                    new Error(
                        `Could not parse JavaScript tracer response. ${stderr.trim()}`
                    )
                );
            }
        });

        child.stdin.on("error", (error) => {
            // Docker may close stdin after an early failure.
            if (!settled) {
                finish(reject, error);
            }
        });

        child.stdin.end(JSON.stringify({ code, input }));
    });
}

module.exports = { executeJavaScriptTrace };
