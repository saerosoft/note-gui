PNPM ?= pnpm
PYTHON ?= python3
PNPM_STORE_DIR ?=
PACK_DIR ?= .tmp/release
FORCE ?=

.PHONY: bootstrap start-all typecheck build test import-check verify-push verify-full verify install install-npm

bootstrap:
	@$(PNPM) install --frozen-lockfile

start-all:
	@$(PNPM) dev

typecheck:
	@$(PNPM) typecheck

build:
	@$(PNPM) build

test:
	@$(PYTHON) scripts/test_source_offer.py
	@$(PNPM) test

import-check: build
	@$(PNPM) test:package

verify-push: typecheck test

verify-full: test import-check
	@$(PNPM) test:independent

verify: verify-full

install: install-npm

install-npm:
	@PNPM="$(PNPM)" PNPM_STORE_DIR="$(PNPM_STORE_DIR)" PACK_DIR="$(PACK_DIR)" FORCE="$(FORCE)" bash scripts/local-install.sh
