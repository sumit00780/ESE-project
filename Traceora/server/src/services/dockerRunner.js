const { spawn, execFile } = require("child_process");
const { randomUUID } = require("crypto");

const DEFAULT_TIMEOUT_MS = 7000;
const DEFAULT_MAX_OUTPUT_BYTES = 2 * 1024 * 1024;

function forceRemoveContainer(containerName) {
    execFile(
        "docker",
        ["rm", "-f", containerName],
        { windowsHide: true },
        () => {}
    );
}

/**
 * Execute a containerized tracer via stdin/stdout JSON with strict sandboxing.
 */
function runDockerTracer({
    imageName,
    containerPrefix = "traceora",
    payload,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    maxOutputBytes = DEFAULT_MAX_OUTPUT_BYTES,
    memory = "128m",
    cpus = "0.5",
    pidsLimit = "32",
    tmpfsMount = "/tmp:rw,noexec,nosuid,size=16m",
    user = "10001:10001",
    languageLabel = "Tracer",
}) {
    return new Promise((resolve, reject) => {
        const containerName = `${containerPrefix}-${randomUUID()}`;

        const dockerArgs = [
            "run",
            "--rm",
            "-i",
            "--name", containerName,
            "--network", "none",
            "--read-only",
            "--tmpfs", tmpfsMount,
            "--memory", memory,
            "--memory-swap", memory,
            "--cpus", cpus,
            "--pids-limit", pidsLimit,
            "--cap-drop", "ALL",
            "--security-opt", "no-new-privileges",
        ];

        if (user) {
            dockerArgs.push("--user", user);
        }

        dockerArgs.push(imageName);

        const child = spawn("docker", dockerArgs, {
            windowsHide: true,
            stdio: ["pipe", "pipe", "pipe"],
        });

        let stdout = "";
        let stderr = "";
        let settled = false;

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

        const timer = setTimeout(() => {
            if (settled) return;
            forceRemoveContainer(containerName);
            child.kill();

            const timeoutError = new Error(
                `${languageLabel} tracing timed out after ${Math.round(timeoutMs / 1000)} seconds.`
            );
            timeoutError.status = 504;
            finish(timeoutError);
        }, timeoutMs);

        child.stdout.on("data", (chunk) => {
            if (settled) return;
            stdout += chunk.toString();

            if (Buffer.byteLength(stdout, "utf8") > maxOutputBytes) {
                forceRemoveContainer(containerName);
                child.kill();

                const sizeError = new Error(
                    `${languageLabel} trace response exceeded the size limit.`
                );
                sizeError.status = 413;
                finish(sizeError);
            }
        });

        child.stderr.on("data", (chunk) => {
            if (settled) return;
            stderr += chunk.toString();
            if (stderr.length > 64000) {
                stderr = stderr.slice(-64000);
            }
        });

        child.on("error", (error) => {
            const wrapped = new Error(`Could not start Docker: ${error.message}`);
            wrapped.status = 503;
            finish(wrapped);
        });

        child.on("close", (exitCode) => {
            if (settled) return;

            if (exitCode !== 0 && !stdout.trim()) {
                const message = stderr.trim() || `${languageLabel} Docker execution failed (exit ${exitCode}).`;
                const error = new Error(message);
                error.status = /daemon|pipe|connect/i.test(message) ? 503 : 502;
                finish(error);
                return;
            }

            try {
                const parsed = JSON.parse(stdout);
                finish(null, parsed);
            } catch {
                const error = new Error(
                    `Could not parse ${languageLabel} tracer response.${stderr.trim() ? ` ${stderr.trim()}` : ""}`
                );
                error.status = 502;
                finish(error);
            }
        });

        child.stdin.on("error", () => {
            // Handled via close/error events.
        });

        child.stdin.end(JSON.stringify(payload));
    });
}

module.exports = { runDockerTracer };
