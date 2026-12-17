#!/usr/bin/env bash
# Mutação dos testes do guia de IC (Quadro #3183): cada mutante tira UMA proteção e o teste TEM que falhar.
# Principal: o filtro de privacidade (nome, CPF, telefone, e-mail, endereço e nascimento nunca vão à IA). Também: bloqueio de medicamento diferente,
# aterramento do texto da IA no prontuário, seção/ilustração fora da biblioteca e campo com valor não conferido.
# Uso: scripts/c3183-mutation.sh  (sai com erro se algum mutante sobreviver; restaura os arquivos no fim)
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
D=supabase/functions/_shared/guiaIc
T="$(mktemp -d /var/tmp/dizevolv-ops/mut-c3183-XXXXXX)"
cp "$D/privacy.ts" "$T/privacy.ts"; cp "$D/plano.ts" "$T/plano.ts"; cp "$D/prompt.ts" "$T/prompt.ts"
restore() { cp "$T/privacy.ts" "$D/privacy.ts"; cp "$T/plano.ts" "$D/plano.ts"; cp "$T/prompt.ts" "$D/prompt.ts"; rm -rf "$T"; }
trap restore EXIT
SURV=0
mut() { # nome, arquivo, trecho original, trecho novo [, arquivo2, original2, novo2]
  restore_files() { cp "$T/privacy.ts" "$D/privacy.ts"; cp "$T/plano.ts" "$D/plano.ts"; cp "$T/prompt.ts" "$D/prompt.ts"; }
  restore_files
  python3 - "$D/$2" "$3" "$4" "${5:+$D/$5}" "${6:-}" "${7:-}" <<'PY' || { echo "MUTANTE INVÁLIDO: $1"; SURV=1; return; }
import sys
def sub(path, a, b):
    s = open(path).read()
    assert a in s, "trecho não encontrado: " + a
    open(path, "w").write(s.replace(a, b, 1))
sub(sys.argv[1], sys.argv[2], sys.argv[3])
if sys.argv[4]:
    sub(sys.argv[4], sys.argv[5], sys.argv[6])
PY
  if npx vitest run "$D" >"$T/out.txt" 2>&1; then echo "SOBREVIVEU  $1"; SURV=1; else echo "MORTO       $1 -> $(grep -E '^ *(→|×)' "$T/out.txt" | head -2 | cut -c1-110 | tr '\n' ' ')"; fi
  restore_files
}
echo "base (sem mutação):"; npx vitest run "$D" >"$T/base.txt" 2>&1 && echo "  verde" || { echo "  VERMELHA ANTES DE MUTAR"; cat "$T/base.txt" | tail -20; exit 1; }
mut "filtro de texto não limpa nada (scrubText devolve o texto cru)" privacy.ts 'let out = String(text ?? "");' 'let out = String(text ?? ""); if (out) return out;'
mut "conferência final desligada (assertNoIdentity não confere)" privacy.ts 'const flat = strip(payload);' 'const flat = strip(payload); if (flat) return;'
mut "SEM filtro e SEM conferência: tudo vai à IA" privacy.ts 'let out = String(text ?? "");' 'let out = String(text ?? ""); if (out) return out;' privacy.ts 'const flat = strip(payload);' 'const flat = strip(payload); if (flat) return;'
mut "payload não passa o texto pelo filtro" prompt.ts 'const texto = scrubText(t.texto, facts.identidade).slice(0, budget);' 'const texto = t.texto.slice(0, budget);'
mut "payload manda o nome do paciente" prompt.ts 'paciente: { idade_anos: facts.paciente.idade, sexo: facts.paciente.sexo },' 'paciente: { idade_anos: facts.paciente.idade, sexo: facts.paciente.sexo, nome: facts.identidade.nome } as AiPayload["paciente"],'
mut "CPF deixa de ser removido" privacy.ts 'out = out.replace(CPF_RE, "[documento removido]")' 'out = out'
mut "e-mail deixa de ser removido" privacy.ts 'out = out.replace(EMAIL_RE, "[e-mail removido]");' ''
mut "nascimento deixa de ser removido" privacy.ts 'for (const form of birthForms(id.nascimento)) out = out.split(form).join("[data removida]");' ''
mut "endereço cadastrado deixa de ser removido" privacy.ts 'if (id.endereco && id.endereco.trim().length >= 6) out = out.split(id.endereco.trim()).join("[endereço removido]");' ''
mut "nome do paciente deixa de ser removido" privacy.ts 'for (const token of [...nameTokens(id.nome), ...addressTokens(id.endereco)]) {' 'for (const token of [...addressTokens(id.endereco)]) {'
mut "medicamento divergente não bloqueia" plano.ts 'if (cadastrado) for (const d of medDiferencas(doc.medicamentos_lista, cadastrado)) erros.push(`Medicamentos: ${d}`);' ''
mut "texto do campo de medicamentos pode diferir da prescrição" plano.ts 'if (norm(doc.meu_plano_individual.medicamentos?.valor) !== norm(medTxt)) erros.push("Medicamentos: o texto do campo difere da prescrição cadastrada");' ''
mut "texto da IA não precisa estar no prontuário" plano.ts 'if (valor && estaNoTexto(valor, fonte)) {' 'if (valor) {'
mut "campo com valor não conferido não bloqueia" plano.ts 'if (c.valor.trim() && c.confirmar) bloqueios.push(' 'if (false) bloqueios.push('
mut "ilustração fora da biblioteca passa" plano.ts 'if (il !== null && !s.ilustracoes_permitidas.includes(il)) {' 'if (false) {'
mut "seção obrigatória pode sair" plano.ts 'if (s.obrigatoria && !doc.secoes.some((d) => d.id_biblioteca === s.id && d.incluir)) erros.push' 'if (false) erros.push'
mut "texto adaptado da IA é aceito" plano.ts 'secoes.push({ id_biblioteca: id, ilustracao_id: il ?? s.ilustracao_padrao, texto_adaptado: null, incluir });' 'secoes.push({ id_biblioteca: id, ilustracao_id: il ?? s.ilustracao_padrao, texto_adaptado: "x", incluir });'
if [ "$SURV" -eq 0 ]; then echo "TODOS OS MUTANTES MORRERAM"; else echo "HÁ MUTANTE VIVO"; exit 1; fi
