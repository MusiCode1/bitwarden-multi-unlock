const src = "^src/";
const feature = `${src}([a-z0-9-]+)/`;

module.exports = {
  forbidden: [
    {
      name: "contract-stays-self-contained",
      comment:
        "src/contract/ holds pure shared types/errors and may only import from src/contract/.",
      severity: "error",
      from: { path: `${src}contract/` },
      to: { pathNot: [`${src}contract/`] },
    },
    {
      name: "core-stays-in-feature",
      comment: "A feature's core/ may only import from its own core/ or src/contract/.",
      severity: "error",
      from: { path: `${feature}core/` },
      to: { pathNot: [`${src}$1/core/`, `${src}contract/`] },
    },
    {
      name: "ports-only-core-or-contract",
      comment: "ports.ts may only import from its own core/ or src/contract/.",
      severity: "error",
      from: { path: `${feature}ports\\.ts$` },
      to: { pathNot: [`${src}$1/core/`, `${src}contract/`] },
    },
    {
      name: "use-public-feature-api",
      comment: "Cross-feature imports must go through a feature's index.ts.",
      severity: "error",
      from: { path: feature },
      to: {
        path: feature,
        pathNot: [`${src}$1/`, `${feature}index\\.ts$`],
      },
    },
    {
      name: "main-uses-public-feature-api",
      comment: "src/main.ts wires features via their public index.ts barrels only.",
      severity: "error",
      from: { path: `${src}main\\.ts$` },
      to: {
        path: feature,
        pathNot: [`${feature}index\\.ts$`],
      },
    },
    {
      name: "no-circular",
      severity: "error",
      from: { path: src },
      to: { circular: true },
    },
    {
      name: "imports-must-resolve",
      severity: "error",
      from: { path: src },
      to: { couldNotResolve: true },
    },
  ],
  options: {
    tsConfig: { fileName: "tsconfig.json" },
    tsPreCompilationDeps: true,
    doNotFollow: { path: "node_modules" },
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "require", "node", "default", "types"],
    },
  },
};
