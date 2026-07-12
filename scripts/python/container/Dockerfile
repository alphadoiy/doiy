FROM python:3.12-slim-bookworm

ENV PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PIP_NO_INPUT=1 \
    PYTHONUNBUFFERED=1 \
    LANG=C.UTF-8

RUN apt-get update && apt-get install -y --no-install-recommends \
    bash \
    ca-certificates \
    curl \
    fontconfig \
    git \
    libcairo2 \
    libffi8 \
    libfribidi0 \
    libgdk-pixbuf-2.0-0 \
    libgirepository-1.0-1 \
    libglib2.0-0 \
    libharfbuzz0b \
    libjpeg62-turbo \
    nodejs \
    npm \
    libopenjp2-7 \
    libpango-1.0-0 \
    libpangoft2-1.0-0 \
    fonts-noto-cjk \
    fonts-noto-color-emoji \
    shared-mime-info \
  && rm -rf /var/lib/apt/lists/*

RUN python -m pip install --no-cache-dir \
    beautifulsoup4 \
    pypdf \
    pymupdf \
    trafilatura \
    weasyprint

WORKDIR /workspace
CMD ["sleep", "infinity"]
