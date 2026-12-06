# CI e branch protection

Workflow: `.github/workflows/ci.yml`, executado em todo push e PR para `main`.

| Job (status check) | O que roda |
| --- | --- |
| `lint` | `npm run lint` (ESLint + regras de camadas) em `apps/extension` |
| `typecheck` | `npm run typecheck` (sintaxe de todos os `.js/.mjs` da extensao via `node --check`) + `python -m compileall apps/api/src`. O projeto e JS puro, sem TypeScript. |
| `build` | `npm run build` (Vite/CRXJS) |
| `test` | `npm test` (extensao) + `pytest` (API, offline) |
| `dependency-check` | `npm audit --omit=dev --audit-level=high` |

Scripts equivalentes na raiz (`package.json`): `npm run lint | typecheck | build | test`.
Na extensao (`apps/extension/package.json`) existem os mesmos quatro scripts.

## Branch protection (main)

Repositorio publico, entao o recurso esta disponivel no plano gratuito.
So configure **depois** de o workflow ter rodado ao menos uma vez (os checks
precisam existir para aparecerem na lista).

### Pela interface

Settings → Branches → Add branch ruleset (ou classic rule) para `main`:

1. Require a pull request before merging.
2. Require status checks to pass before merging + Require branches to be up to date.
3. Adicione os checks: `lint`, `typecheck`, `build`, `test`, `dependency-check`.
4. (Opcional) Do not allow bypassing the above settings.

### Pela CLI

```bash
gh api -X PUT repos/Kerubink/QualiFlow/branches/main/protection --input - <<'JSON'
{
  "required_status_checks": {
    "strict": true,
    "contexts": ["lint", "typecheck", "build", "test", "dependency-check"]
  },
  "enforce_admins": true,
  "required_pull_request_reviews": null,
  "restrictions": null
}
JSON
```

Validacao: abra um PR com um erro de lint; o botao de merge deve ficar bloqueado
ate o check `lint` ficar verde. Anexe um print na entrega.
