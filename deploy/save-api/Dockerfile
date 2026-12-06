FROM python:3.13-alpine

RUN adduser -D -u 10001 app && mkdir -p /data && chown app:app /data
WORKDIR /app
COPY server.py /app/server.py

ENV SAVE_DB=/data/saves.db PORT=8081 HOST=0.0.0.0 PYTHONUNBUFFERED=1
USER app
VOLUME /data
EXPOSE 8081
CMD ["python", "server.py"]
