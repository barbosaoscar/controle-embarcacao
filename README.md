# Controle de Bordo – versão 1

App pessoal do Imediato (PWA) com GitHub Pages + Supabase.

- `index.html`: abre na tela do PIN do barco (só certificados). O Oscar entra por "Entrar com e-mail" e vê o app completo.
- `supabase/schema.sql`: banco de dados e regras de acesso
- `forms/`: modelos da empresa + motor que gera os formulários de sexta (roda no GitHub Actions)
- `scripts/lembretes.mjs`: notificações diárias no iPhone
- `.github/workflows/`: rotinas automáticas (formulários a cada 15 min, lembretes 06:30 e 14:00, commit mensal para manter ativo)

## Segredos (GitHub → Settings → Secrets and variables → Actions)
| Nome | Onde pegar |
|---|---|
| `SUPABASE_URL` | Supabase → Project Settings → API → Project URL |
| `SUPABASE_SERVICE_KEY` | Supabase → Project Settings → API → chave `service_role` / secret |
| `VAPID_PRIVATE_KEY` | arquivo `segredos-github.txt` enviado pelo Claude |

Nenhum dado pessoal (CPF, assinaturas, certificados) fica neste repositório: tudo isso mora no Supabase, protegido por login.
