PNPM ?= pnpm
PYTHON ?= python3

.PHONY: bootstrap start-all typecheck build test import-check verify-push verify-full verify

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
