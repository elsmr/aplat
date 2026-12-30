# Node does not run in the emulator, so the parts for another processor are fetched, not built there.
FROM --platform=$BUILDPLATFORM node:26-trixie-slim AS parts
ARG TARGETARCH
WORKDIR /app
RUN npm install --global pnpm@12.5.1
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
# All of them, or pnpm also installs what only the others need.
COPY app/package.json app/
COPY cli/package.json cli/
COPY installer/package.json installer/
COPY packages/aplat-api/package.json packages/aplat-api/
COPY packages/aplat-core/package.json packages/aplat-core/
COPY packages/aplat-dashboard/package.json packages/aplat-dashboard/
COPY packages/aplat-design/package.json packages/aplat-design/
COPY packages/aplat-kit/package.json packages/aplat-kit/
COPY packages/eink-devices/package.json packages/eink-devices/
COPY packages/eink-emulator/package.json packages/eink-emulator/
COPY server/package.json server/
# Then away with the compiler of TypeScript, that valibot asks for and nobody uses here, with what only installs Electron, draws on graphics cards or tells of crashes, and all of onnxruntime-web but the one build that Node loads.
RUN arch=$(echo $TARGETARCH | sed s/amd64/x64/) \
  && pnpm install --filter screen-server... --prod --frozen-lockfile --os linux --cpu $arch --libc glibc \
  && ELECTRON_INSTALL_ARCH=$arch node server/node_modules/electron/install.js \
  && rm -r node_modules/.pnpm/typescript@* node_modules/.pnpm/@electron* node_modules/.pnpm/@types* node_modules/.pnpm/undici* \
  && find -L server/node_modules/electron/dist \( -name 'libvulkan*' -o -name '*swiftshader*' -o -name 'chrome_crashpad*' -o -name chrome-sandbox -o -path '*/locales/*' ! -name en-US.pak \) -type f -delete \
  && find -L server/node_modules/onnxruntime-web/dist -type f ! -name ort.node.min.mjs ! -name 'ort-wasm-simd-threaded.mjs' ! -name 'ort-wasm-simd-threaded.wasm' -delete \
  && find node_modules/.pnpm -type f \( -name '*.map' -o -name '*.d.ts' \) -delete

# The firmware is made elsewhere, with the key that the screens know: `SIGN=aplat.firmware ./run screen` in `firmware/`. A release says FIRMWARE=needed.
FROM --platform=$BUILDPLATFORM debian:trixie-slim AS firmware
ARG FIRMWARE=wanted
COPY firmware/start.bin firmware/aplat.firmwar[e] firmware/aplat.licenses.tx[t] /firmware/
RUN [ -s /firmware/aplat.firmware ] && [ -s /firmware/aplat.licenses.txt ] || { echo "firmware/aplat.firmware or aplat.licenses.txt is not there, so this image is not complete: screens get no new version from it. See docs/08."; [ $FIRMWARE != needed ]; }

FROM debian:trixie-slim AS system
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates fontconfig fonts-dejavu-core fonts-dejavu-mono fonts-inter git libasound2t64 libgbm1 libgtk-3-0t64 libnss3 tini tzdata \
  && useradd --uid 1000 --no-create-home aplat
COPY docker/fonts.conf /etc/fonts/local.conf
COPY docker/healthy /usr/local/bin/healthy
COPY docker/collect /collect
COPY --from=parts /app /app
RUN sh /collect /out /app/server/node_modules/electron/dist

FROM scratch AS aplat
COPY --from=system /out /
WORKDIR /app
COPY LICENSE THIRD-PARTY.md ./
COPY --from=parts /app/node_modules node_modules
COPY --from=parts /app/server/node_modules server/node_modules
COPY --from=firmware /firmware firmware
COPY protocol/src/alone protocol/src/alone
COPY dashboards dashboards
COPY kit kit
COPY --from=parts /app/packages packages
COPY packages packages
COPY skills skills
COPY app/dist app/dist
COPY installer/dist installer/dist
COPY server server
USER aplat
# A number like 1.4.0 for a release. `dev` is no version: then Aplat says that you built it.
ARG VERSION=dev
ENV HOME=/tmp APLAT_CONTAINER=yes APLAT_VERSION=$VERSION
VOLUME /data
EXPOSE 4180
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s CMD ["healthy"]
# Without a size for the screen that is not there, windows are one pixel large. The process of its own that Chromium has for the network is in no sandbox on Linux,
# so it guards nothing here.
ENTRYPOINT ["tini", "--", "server/node_modules/electron/dist/electron", "server", "/data/screens.json", "--ozone-platform=headless", "--ozone-override-screen-size=1872,1404", "--enable-features=NetworkServiceInProcess2", "--log-level=3"]

# The app for Home Assistant, `docker build --target home-assistant`. There /data belongs to root, so it begins as root.
FROM aplat AS home-assistant
ARG VERSION=dev
USER root
ENV APLAT_HOME_TOKEN=/tmp/home-token
COPY docker/start /usr/local/bin/start
LABEL io.hass.type=app io.hass.version=$VERSION io.hass.arch="aarch64|amd64"
ENTRYPOINT ["start", "tini", "--", "server/node_modules/electron/dist/electron", "server", "/data/screens.json", "--ozone-platform=headless", "--ozone-override-screen-size=1872,1404", "--enable-features=NetworkServiceInProcess2", "--log-level=3"]

# What one gets without a target.
FROM aplat
