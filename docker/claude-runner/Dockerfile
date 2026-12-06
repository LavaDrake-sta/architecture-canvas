# Sandbox for "Build with Claude": Claude Code runs in here instead of directly on your computer.
# It sees only the project folder (mounted at /workspace), runs as a normal user, and has the
# tools a build usually needs: git, Node/npm, Python/pip.
#
# Build it once:  docker build -t architecture-canvas/claude-runner docker/claude-runner
#   (or VS Code: Terminal -> Run Task -> "Claude sandbox: build image")
FROM node:22-bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends git python3 python3-pip python3-venv ripgrep ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && ln -s /usr/bin/python3 /usr/local/bin/python

RUN npm install -g @anthropic-ai/claude-code && npm cache clean --force

# The mounted folder belongs to another user id; let git work in it anyway.
RUN git config --system --add safe.directory '*'

ENV DISABLE_AUTOUPDATER=1 \
    PIP_BREAK_SYSTEM_PACKAGES=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

# "node" is the non-root user that comes with the base image.
USER node
WORKDIR /workspace
CMD ["claude", "--version"]
