# Makefile for vizz multi-language development and demo workflows.
# See docs/architecture.md for layout details.
# `make check` is the verify-only handoff gate: if it passes locally, CI should pass.

.DEFAULT_GOAL := help

# Use only the checked-in python/uv.toml (which sets required-version, exclude-newer,
# and the first-party fdu exemption) so ambient uv settings cannot contaminate python/uv.lock.
UV_CONFIG_FILE := $(CURDIR)/python/uv.toml
export UV_CONFIG_FILE
unexport UV_EXCLUDE_NEWER

PYTHON_DIR := python
TS_DIR := typescript
DIST_DIR := dist
UV ?= uv
NODE ?= node
PNPM ?= pnpm

.PHONY: help install install-locked fmt lint lint-check test check build verify-package demo dossier serve fonts-pull clean \
	python-install python-install-locked python-fmt python-fmt-check python-lint \
	python-typecheck python-lint-check python-test python-check python-build python-verify-package \
	ts-install ts-lock-check ts-typecheck ts-check ts-test

FONTSET ?= public

help:
	@echo "make install        Sync python/.venv (uv.lock) and typescript/node_modules (pnpm-lock.yaml)"
	@echo "make check          Verify-only handoff gate (uv/pnpm lockfiles, ruff/basedpyright, tsc, TS & Python tests)"
	@echo "make fmt            Format Python sources with ruff"
	@echo "make lint           Run Python lint and strict BasedPyright checks"
	@echo "make test           Run TypeScript/Node contract tests and Python pytest suite"
	@echo "make build          Build offline locked Python sdist and wheel into dist/"
	@echo "make verify-package Build and verify sdist hygiene, wheel contents, and isolated CLI smoke test"
	@echo "make demo           Build standalone dist/vizz-dossier.html God-View Dossier for this repository"
	@echo "make dossier        Alias for make demo"
	@echo "make serve          Serve the live God-View Dossier for this repository over loopback HTTP"
	@echo "make fonts-pull     Download curated offline fontset into ~/.cache/vizz/fonts (FONTSET=public|all|<id>)"
	@echo "make clean          Remove generated dist/, fixtures/, and caches"

install: python-install ts-install

install-locked: python-install-locked ts-install

fmt: python-fmt

lint: python-lint-check

lint-check: python-lint-check

test: ts-test python-test

check: python-check ts-check

build: python-build

verify-package: python-verify-package

demo:
	$(UV) run --project $(PYTHON_DIR) --locked vizz build . --overlay explorations/repo-dossier/vizz_overlay.json --out $(DIST_DIR)/vizz-dossier.html

dossier: demo

serve:
	$(UV) run --project $(PYTHON_DIR) --locked vizz serve . --overlay explorations/repo-dossier/vizz_overlay.json

fonts-pull:
	@if [ "$(FONTSET)" = "all" ]; then \
		$(UV) run --project $(PYTHON_DIR) --locked vizz fonts pull --all; \
	else \
		$(UV) run --project $(PYTHON_DIR) --locked vizz fonts pull "$(FONTSET)"; \
	fi

# ---- Python targets (simple-modern-uv) ----

python-install:
	$(UV) sync --project $(PYTHON_DIR) --all-extras --all-groups

python-install-locked:
	$(UV) sync --project $(PYTHON_DIR) --locked --all-extras --all-groups

python-fmt:
	$(UV) run --project $(PYTHON_DIR) --locked ruff format --config $(PYTHON_DIR)/pyproject.toml $(PYTHON_DIR)/src $(PYTHON_DIR)/tests $(PYTHON_DIR)/hatch_build.py devtools plugins/metabrowser-atlas/sidekick.py

python-fmt-check:
	$(UV) run --project $(PYTHON_DIR) --locked ruff format --config $(PYTHON_DIR)/pyproject.toml --check $(PYTHON_DIR)/src $(PYTHON_DIR)/tests $(PYTHON_DIR)/hatch_build.py devtools plugins/metabrowser-atlas/sidekick.py

python-lint:
	$(UV) run --project $(PYTHON_DIR) --locked ruff check --config $(PYTHON_DIR)/pyproject.toml $(PYTHON_DIR)/src $(PYTHON_DIR)/tests $(PYTHON_DIR)/hatch_build.py devtools plugins/metabrowser-atlas/sidekick.py

python-typecheck:
	$(UV) run --project $(PYTHON_DIR) --locked basedpyright --project $(PYTHON_DIR)/pyproject.toml
	$(UV) run --project $(PYTHON_DIR) --locked --all-groups basedpyright --project $(PYTHON_DIR)/pyproject.toml $(PYTHON_DIR)/hatch_build.py devtools plugins/metabrowser-atlas/sidekick.py

python-lint-check: python-fmt-check python-lint python-typecheck

python-test:
	$(UV) run --project $(PYTHON_DIR) --locked --all-groups pytest $(PYTHON_DIR)/tests

python-check:
	$(UV) lock --project $(PYTHON_DIR) --check
	$(MAKE) python-lint-check
	$(MAKE) python-test

python-build:
	$(UV) sync --project $(PYTHON_DIR) --locked --only-group build
	py="$$($(UV) run --project $(PYTHON_DIR) --no-sync python -c 'import sys; sys.stdout.write(sys.executable)')" && \
		$(UV) build --clear --no-build-isolation --offline --python "$$py" --out-dir $(DIST_DIR) $(PYTHON_DIR)
	rm -f $(DIST_DIR)/.gitignore

python-verify-package: python-build
	$(UV) run --project $(PYTHON_DIR) --no-sync python devtools/verify_package.py --dist-dir $(DIST_DIR)

# ---- TypeScript / JavaScript targets ----

ts-install:
	$(PNPM) --dir $(TS_DIR) install --frozen-lockfile

ts-lock-check:
	$(PNPM) --dir $(TS_DIR) install --frozen-lockfile --lockfile-only --offline

ts-typecheck:
	$(PNPM) --dir $(TS_DIR) run typecheck

ts-check: ts-lock-check ts-typecheck ts-test

ts-test:
	$(NODE) --check $(TS_DIR)/src/*.js $(TS_DIR)/src/*.mjs $(TS_DIR)/tests/*.mjs plugins/metabrowser-vizdoc/*.js plugins/metabrowser-atlas/*.js
	$(NODE) --test \
		$(TS_DIR)/tests/test_vizdoc.mjs \
		$(TS_DIR)/tests/test_viz_canvas.mjs \
		$(TS_DIR)/tests/test_atlas_shell.mjs \
		$(TS_DIR)/tests/test_plate_registry.mjs \
		$(TS_DIR)/tests/test_esm_exports.mjs \
		$(TS_DIR)/tests/test_metabrowser_atlas_plugin.mjs \
		$(TS_DIR)/tests/test_code_river.mjs \
		$(TS_DIR)/tests/test_tooltip_dock.mjs \
		$(TS_DIR)/tests/test_canvas_motion.mjs \
		$(TS_DIR)/tests/test_dossier_ui.mjs \
		$(TS_DIR)/tests/test_deps_ui.mjs

clean:
	rm -rf $(DIST_DIR) fixtures \
		$(PYTHON_DIR)/dist $(PYTHON_DIR)/*.egg-info \
		$(PYTHON_DIR)/.pytest_cache $(PYTHON_DIR)/.ruff_cache \
		.pytest_cache .ruff_cache
	find $(PYTHON_DIR) -type d -name "__pycache__" -exec rm -rf {} +
