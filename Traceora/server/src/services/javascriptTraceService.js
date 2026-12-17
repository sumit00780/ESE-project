const { runDockerTracer } = require("./dockerRunner");

const IMAGE_NAME = process.env.JS_TRACER_IMAGE || "traceora-javascript-tracer:1.9";
const EXECUTION_TIMEOUT = 7000;

function executeJavaScriptTrace({ code, input = "" }) {
    return runDockerTracer({
        imageName: IMAGE_NAME,
        containerPrefix: "traceora-js",
        payload: { code, input },
        timeoutMs: EXECUTION_TIMEOUT,
        memory: "128m",
        cpus: "0.5",
        pidsLimit: "32",
        tmpfsMount: "/tmp:rw,noexec,nosuid,size=16m",
        user: "node",
        languageLabel: "JavaScript",
    });
}

module.exports = { executeJavaScriptTrace };
