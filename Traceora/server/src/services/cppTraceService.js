const { runDockerTracer } = require("./dockerRunner");

const IMAGE_NAME = process.env.CPP_TRACER_IMAGE || "traceora-cpp-tracer:1.7";
const EXECUTION_TIMEOUT = 30000;

function executeCppTrace({ code, input = "" }) {
    return runDockerTracer({
        imageName: IMAGE_NAME,
        containerPrefix: "traceora-cpp",
        payload: { code, input },
        timeoutMs: EXECUTION_TIMEOUT,
        memory: "256m",
        cpus: "0.5",
        pidsLimit: "32",
        tmpfsMount: "/tmp:rw,exec,nosuid,size=64m",
        user: "10001:10001",
        languageLabel: "C++",
    });
}

module.exports = { executeCppTrace };
