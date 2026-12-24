FROM node:26.12-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

# NDLOCR-Lite: reads Japanese text in images. Pinned version, with the models inside its repository
FROM node:26.12-bookworm-slim AS ocr
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates git python3-venv
RUN git init -q /ndl && cd /ndl \
 && git fetch -q --depth 1 https://github.com/ndl-lab/ndlocr-lite 339d8e458774f8f63b833135df16ccae500eb04a \
 && git checkout -q FETCH_HEAD && rm -rf .git
# flet is only their desktop window, which is not used here
RUN python3 -m venv /opt/ocr && grep -v '^flet' /ndl/requirements.txt > /tmp/req.txt \
 && /opt/ocr/bin/pip install --no-cache-dir --only-binary :all: -r /tmp/req.txt

FROM node:26.12-bookworm-slim
# intel-media-va-driver-non-free: video conversion on Intel GPUs
RUN sed -i 's/^Components: main$/Components: main contrib non-free/' /etc/apt/sources.list.d/debian.sources \
 && apt-get update && apt-get install -y --no-install-recommends ffmpeg intel-media-va-driver-non-free libarchive-tools libjxl-tools python3 && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production LANG=C.UTF-8 PYTHONDONTWRITEBYTECODE=1 HOME=/tmp \
    LIBRARY=/library DATA=/data PYTHON=/opt/ocr/bin/python NDLOCR=/opt/ndl/src BODY_SIZE_LIMIT=100M
WORKDIR /app
COPY --from=ocr /opt/ocr /opt/ocr
COPY --from=ocr /ndl /opt/ndl
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/build build
COPY package.json ./
COPY src src
COPY ocr ocr
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s CMD ["node", "-e", "fetch('http://127.0.0.1:3000/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "build"]
