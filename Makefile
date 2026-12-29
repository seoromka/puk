BUN := $(shell command -v bun || echo 'npx -y bun@1.5.0')
BINDIR ?= $(HOME)/.local/bin

.PHONY: install
install:
	$(BUN) install --frozen-lockfile
	$(BUN) run build
	mkdir -p "$(BINDIR)"
	install -m 755 dist/puk "$(BINDIR)/puk"

.PHONY: release
release:
	node scripts/release.mjs $(BUN)
