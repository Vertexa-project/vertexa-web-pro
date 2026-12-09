# Variação de formato (Quadro #2689): outro profissional — colunas diferentes (sem RIR, "Carga (kg)", "Intervalo", "Observações"),
# nomes que quebram em 2 linhas, células alinhadas ao topo, marcador "TREINO A · SEGUNDA-FEIRA".
from reportlab.lib.pagesizes import A4
from reportlab.platypus import SimpleDocTemplate, Paragraph, Table, TableStyle, Spacer
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib import colors
st=getSampleStyleSheet(); sm=ParagraphStyle('sm',parent=st['BodyText'],fontSize=9,leading=11)
P=lambda t:Paragraph(t,sm)
def tbl(rows):
    data=[[P('<b>%s</b>'%h) for h in ['Exercício','Séries','Repetições','Carga (kg)','Intervalo','Observações']]]+[[P(c) for c in r] for r in rows]
    t=Table(data,colWidths=[110,42,62,52,52,170],repeatRows=1)
    t.setStyle(TableStyle([('GRID',(0,0),(-1,-1),.4,colors.grey),('VALIGN',(0,0),(-1,-1),'TOP')])); return t
s=[Paragraph('Ficha de treino · Plano A/B',st['Title']),P('Paciente: Fulano de Tal'),Spacer(1,8),
 Paragraph('TREINO A · SEGUNDA-FEIRA',st['Heading2']),P('Peito e tríceps'),Spacer(1,4),
 tbl([['Supino reto com barra na máquina smith','4','8 a 10','40','90 s','Controle a descida em 3 segundos e mantenha as escápulas fixas durante toda a série.'],
      ['Crucifixo','3','12','14','60 s','Amplitude confortável.'],
      ['Tríceps pulley','3','10-12','25','60 s','—']]),
 Spacer(1,12),Paragraph('TREINO B · QUARTA-FEIRA',st['Heading2']),P('Costas e bíceps'),Spacer(1,4),
 tbl([['Puxada frontal','4','10','45','90 s','Sem balançar.'],
      ['Remada curvada com barra livre','3','8-10','30','2 min','Coluna neutra e quadril para trás durante a remada.']])]
SimpleDocTemplate('Ficha treino AB outro formato.pdf',pagesize=A4).build(s)
