
FROM eclipse-temurin:21-jdk-alpine

WORKDIR /app

COPY Tracer.java /app/Tracer.java

RUN javac Tracer.java

USER 10001:10001

ENTRYPOINT ["java", "-cp", "/app", "Tracer"]
