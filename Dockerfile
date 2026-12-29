# Node does not run in the emulator, so the parts for another processor are fetched, not built there.
FROM --platform=$BUILDPLATFORM node:26-trixie-slim AS parts
ARG TARGETARCH
WORKDIR /app
RUN npm install --global pnpm@12.5.1
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
# All of them, or pnpm also installs what only the others need.
COPY app/package.json app/
COPY design/package.json design/
COPY installer/package.json installer/
COPY server/package.json server/
RUN arch=$(echo $TARGETARCH | sed s/amd64/x64/) \
  && pnpm install --filter screen-server --prod --frozen-lockfile --os linux --cpu $arch --libc glibc \
  && ELECTRON_INSTALL_ARCH=$arch node server/node_modules/electron/install.js

FROM debian:trixie-slim
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates fontconfig fonts-inter git libasound2t64 libgbm1 libgtk-3-0t64 libnss3 tini tzdata \
  && rm -rf /var/lib/apt/lists/* \
  && useradd --uid 1000 --no-create-home aplat \
  && install -d -o aplat -g aplat /data
COPY docker/fonts.conf /etc/fonts/local.conf
RUN fc-cache -s
COPY docker/healthy /usr/local/bin/healthy
WORKDIR /app
COPY LICENSE THIRD-PARTY.md ./
COPY --from=parts /app/node_modules node_modules
COPY --from=parts /app/server/node_modules server/node_modules
COPY protocol/src/alone protocol/src/alone
COPY dashboards dashboards
COPY devices devices
COPY emulator emulator
COPY kit kit
COPY app/dist app/dist
COPY installer/dist installer/dist
COPY server server
USER aplat
ENV HOME=/tmp APLAT_CONTAINER=yes
VOLUME /data
EXPOSE 4180
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s CMD ["healthy"]
# Without a size for the screen that is not there, windows are one pixel large.
ENTRYPOINT ["tini", "--", "server/node_modules/electron/dist/electron", "server", "/data/screens.json", "--ozone-platform=headless", "--ozone-override-screen-size=1872,1404", "--log-level=3"]
