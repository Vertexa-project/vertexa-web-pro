# Fixture SINTÉTICA do Quadro #2705: ficha em linhas "Exercício | Séries: N | Repetições: N | Descanso: N s" (formato do PDF que a cliente importou,
# com exercícios e valores inventados). Uso: PYTHONPATH=... python3 mk_treino_rotulado.py  (gera "Ficha treino rotulada sintetica.pdf")
from reportlab.lib.pagesizes import A4
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer
from reportlab.lib.styles import getSampleStyleSheet
st = getSampleStyleSheet()
dias = [
  ("Dia 1 · Terça", [("Remada cavalinho", 4, "10", "90 s", None), ("Pull-over na polia", 3, "12", "60 s", None), ("Rosca scott com halteres", 3, "10", "75 s", "Carga: 12 kg"), ("Prancha lateral", 3, "30", "45 s", None)]),
  ("Dia 2 · Quinta", [("Agachamento no pêndulo", 4, "8", "2 min", None), ("Cadeira adutora", 3, "15", "60 s", None), ("Stiff com halteres", 3, "10", "90 s", "RIR: 2")]),
  ("Dia 3 · Sábado", [("Supino declinado na barra", 3, "8", "120 s", "Obs: pausa no peito"), ("Crucifixo inverso na máquina", 3, "15", "60 s", None)]),
]
s = [Paragraph("Ficha de treino sintética (teste)", st["Title"]), Paragraph("Paciente: Fulano de Tal", st["BodyText"]), Spacer(1, 8)]
for titulo, exs in dias:
    s.append(Paragraph(titulo, st["Heading2"]))
    for nome, series, reps, desc, extra in exs:
        linha = f"{nome} | Séries: {series} | Repetições: {reps} | Descanso: {desc}" + (f" | {extra}" if extra else "")
        s.append(Paragraph(linha, st["BodyText"]))
    s.append(Spacer(1, 6))
SimpleDocTemplate("Ficha treino rotulada sintetica.pdf", pagesize=A4).build(s)
