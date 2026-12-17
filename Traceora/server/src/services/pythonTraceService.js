const { runDockerTracer } = require("./dockerRunner");

const IMAGE_NAME = process.env.PYTHON_TRACER_IMAGE || "traceora-python-tracer:1.0";
const EXECUTION_TIMEOUT = 7000;

function executePythonTrace({ code, input = "" }) {
    return runDockerTracer({
        imageName: IMAGE_NAME,
        containerPrefix: "traceora-py",
        payload: { code, input },
        timeoutMs: EXECUTION_TIMEOUT,
        memory: "128m",
        cpus: "0.5",
        pidsLimit: "32",
        tmpfsMount: "/tmp:rw,noexec,nosuid,size=16m",
        user: "10001:10001",
        languageLabel: "Python",
    });
}

module.exports = { executePythonTrace };
