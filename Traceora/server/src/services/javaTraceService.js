const { runDockerTracer } = require("./dockerRunner");

const IMAGE_NAME = process.env.JAVA_TRACER_IMAGE || "traceora-java-tracer:1.0";
const EXECUTION_TIMEOUT = 25000;

function executeJavaTrace({ code, input = "" }) {
    return runDockerTracer({
        imageName: IMAGE_NAME,
        containerPrefix: "traceora-java",
        payload: { code, input },
        timeoutMs: EXECUTION_TIMEOUT,
        memory: "384m",
        cpus: "0.5",
        pidsLimit: "128",
        tmpfsMount: "/tmp:rw,noexec,nosuid,size=64m",
        user: "10001:10001",
        languageLabel: "Java",
    });
}

module.exports = { executeJavaTrace };
