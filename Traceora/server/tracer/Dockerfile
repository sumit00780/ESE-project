FROM python:3.13-alpine

WORKDIR /app

COPY tracer.py /app/tracer.py

RUN adduser -D -u 10001 tracer

USER 10001:10001

ENTRYPOINT ["python", "-I", "/app/tracer.py"]
