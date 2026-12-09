# Fixture do Quadro #2689: ficha de hipertrofia de 5 dias em TABELA (reportlab), parecida com a descrita no PDF de correções da cliente.
from reportlab.lib.pagesizes import A4
from reportlab.platypus import SimpleDocTemplate, Paragraph, Table, TableStyle, Spacer, PageBreak
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib import colors
st=getSampleStyleSheet()
sm=ParagraphStyle('sm',parent=st['BodyText'],fontSize=8,leading=10)
ctr=ParagraphStyle('ctr',parent=sm,alignment=1)
hd=ParagraphStyle('hd',parent=sm,textColor=colors.white,fontName='Helvetica-Bold')
hdc=ParagraphStyle('hdc',parent=hd,alignment=1)
day=ParagraphStyle('day',parent=st['Heading2'],textColor=colors.white,backColor=colors.HexColor('#222222'),borderPadding=4,spaceBefore=8)
sub=ParagraphStyle('sub',parent=st['BodyText'],fontSize=10,leading=13,spaceAfter=4)
P=lambda t,s=sm:Paragraph(t,s)
DAYS=[
 ('DIA 1 · SEGUNDA','Empurrar: peito, ombro e tríceps',[
  ('Supino reto com barra','4','6–8','1–2','2–3 min','Escápulas fixas no banco; desça a barra até a linha do mamilo.'),
  ('Supino inclinado com halteres','3','8–10','1–2','2 min','Banco a 30°; não bata os halteres no topo.'),
  ('Desenvolvimento militar com halteres','3','8–10','1–2','2 min','Costelas para baixo, sem hiperextender a lombar.'),
  ('Elevação lateral','3','12–15','0–1','60–90 s','Cotovelos levemente flexionados; controle a descida.'),
  ('Crucifixo na polia (crossover)','3','12–15','1','60 s','Mantenha o peitoral alongado no fim do movimento.'),
  ('Tríceps corda na polia','3','10-12','1-2','60-90 s','Cotovelos colados ao corpo; abra a corda no final.'),
  ('Tríceps francês unilateral','2','12','0','90 s','Amplitude completa.')]),
 ('DIA 2 · TERÇA','Puxar: costas e bíceps',[
  ('Puxada alta aberta','4','8–10','1–2','2 min','Inicie o movimento pelas escápulas.'),
  ('Remada curvada com barra','3','6–8','1–2','2–3 min','Tronco a 45°, coluna neutra durante toda a série.'),
  ('Remada baixa com triângulo','3','10–12','1–2','90 s','Peito aberto, sem balançar o tronco.'),
  ('Face pull','3','15–20','1','60 s','Puxe em direção ao rosto com cotovelos altos.'),
  ('Rosca direta com barra W','3','8–10','1','90 s','Sem balançar o corpo.'),
  ('Rosca martelo','2','10–12','0–1','60 s','Pegada neutra, cotovelos fixos.')]),
 ('DIA 3 · QUARTA','Pernas: quadríceps e glúteos',[
  ('Agachamento livre','4','6–8','1–2','2–3 min','Joelhos acompanham a direção dos pés; profundidade até paralelo.'),
  ('Leg press 45°','3','10–12','1–2','2 min','Não deixe o quadril descolar do encosto.'),
  ('Cadeira extensora','3','12–15','0–1','60–90 s','Pausa de 1 segundo no topo.'),
  ('Passada com halteres','3','10','1–2','90 s','Passos longos para enfatizar o glúteo.'),
  ('Elevação pélvica na barra','3','8–10','1','2 min','Queixo no peito; trave o quadril no topo.'),
  ('Panturrilha em pé','4','12–15','0','45 s','Alongue bem embaixo e suba até o máximo.')]),
 ('DIA 4 · SEXTA','Puxar B: costas e posteriores',[
  ('Barra fixa assistida','3','6–10','1–2','2 min','Ombros para baixo e para trás antes de subir.'),
  ('Remada unilateral com halter','3','8–10','1–2','90 s','Apoie o joelho e a mão no banco.'),
  ('Pulldown com pegada neutra','3','10–12','1','90 s','Leve a barra até a altura do queixo.'),
  ('Stiff com barra','3','8–10','1–2','2 min','Quadril para trás, barra rente às pernas.'),
  ('Mesa flexora','3','10–12','0–1','90 s','Evite tirar o quadril da maca.'),
  ('Rosca inversa na polia','2','12–15','1','60 s','Punhos neutros.'),
  ('Abdominal infra no banco','3','12–15','1','60 s','Controle a descida, sem balanço.')]),
 ('DIA 5 · SÁBADO','Superiores: peito, ombro e braços',[
  ('Supino reto com halteres','3','8–10','1–2','2 min','Mantenha os pulsos alinhados com os antebraços.'),
  ('Remada alta no cabo','3','10–12','1','90 s','Cotovelos abaixo dos punhos durante a subida.'),
  ('Elevação frontal com anilha','2','12','1','60 s','Até a altura dos olhos, sem impulso.'),
  ('Rosca alternada','3','10-12','0-1','60–90 s','Supine o punho na subida.'),
  ('Tríceps testa com barra W','3','8–10','1','90 s','Barra desce até a testa; cotovelos fixos.'),
  ('Flexão de braço com pausa','2','8-12','0','60 s','Escápulas estáveis; pause 1 s embaixo.')]),
]
assert sum(len(d[2]) for d in DAYS)==32
def cb(c,d):
    c.saveState();c.setFont('Helvetica',7);c.drawString(40,22,'Treino Hipertrofia 5 dias · Uso exclusivo do paciente · Página %d'%d.page);c.restoreState()
doc=SimpleDocTemplate('Treino Hipertrofia 5 dias.pdf',pagesize=A4,leftMargin=40,rightMargin=40,topMargin=40,bottomMargin=40)
s=[Paragraph('Treino Hipertrofia 5 dias',st['Title']),
 Table([[P('Nome: ______________________________'),P('Início: ___/___/___')],[P('Objetivo: Hipertrofia'),P('Nível: Intermediário')]],colWidths=[260,200]),
 Spacer(1,6),P('<b>Semana</b>'),
 Table([[P('<b>Seg</b>',ctr),P('<b>Ter</b>',ctr),P('<b>Qua</b>',ctr),P('<b>Qui</b>',ctr),P('<b>Sex</b>',ctr),P('<b>Sáb</b>',ctr),P('<b>Dom</b>',ctr)],[P(x,ctr) for x in ['Empurrar','Puxar A','Pernas','Descanso','Puxar B','Superiores','Descanso']]],colWidths=[66]*7,style=[('GRID',(0,0),(-1,-1),.4,colors.grey)]),
 Spacer(1,6),P('<b>Volume semanal (séries efetivas)</b>'),
 Table([[P('<b>Grupo</b>'),P('<b>Séries/semana</b>',ctr),P('<b>Frequência</b>',ctr)]]+[[P(g),P(n,ctr),P('2x',ctr)] for g,n in [('Peito','16'),('Ombros (lateral + anterior + posterior)','16'),('Quadríceps','16'),('Posterior de coxa e glúteo','17'),('Bíceps','11'),('Tríceps','11'),('Costas','19'),('Panturrilha','8')]],colWidths=[220,100,80],style=[('GRID',(0,0),(-1,-1),.4,colors.grey)]),
 Spacer(1,6),P('<b>Como ler a ficha</b>'),
 P('• RIR (repetições em reserva): quantas repetições ainda caberiam no fim da série. RIR 1–2 = parar com 1 a 2 repetições sobrando, com técnica limpa.'),
 P('• Progressão dupla: trabalhe dentro da faixa de repetições. Quando bater o topo da faixa em todas as séries, suba 2 a 5% na carga na próxima sessão.'),
 P('• Aquecimento: 5 a 8 minutos de cardio leve e 2 a 3 séries de aproximação no primeiro exercício do dia (50%, 70% e 85% da carga de trabalho).'),
 P('• Cadência: 2 segundos na descida, sem pausa longa; controle total do movimento.'),
 PageBreak()]
for i,(m,subt,rows) in enumerate(DAYS):
    block=[Paragraph(m,day),Paragraph(subt,sub)]
    data=[[P('Exercício',hd),P('Séries',hdc),P('Reps',hdc),P('RIR',hdc),P('Descanso',hdc),P('Nota técnica',hd)]]+[[P(n),P(a,ctr),P(b,ctr),P(c,ctr),P(d,ctr),P(e)] for n,a,b,c,d,e in rows]
    t=Table(data,colWidths=[150,38,48,38,58,180],repeatRows=1)
    t.setStyle(TableStyle([('GRID',(0,0),(-1,-1),.4,colors.grey),('BACKGROUND',(0,0),(-1,0),colors.HexColor('#444444')),('VALIGN',(0,0),(-1,-1),'MIDDLE'),('TOPPADDING',(0,0),(-1,-1),4),('BOTTOMPADDING',(0,0),(-1,-1),4)]))
    block.append(t); block.append(Spacer(1,10))
    s+=block
    if i in (1,3): s.append(PageBreak())
s.append(P('Descanso: 2–3 min nos compostos pesados. Em caso de dor, interrompa o exercício e avise o profissional. Ficha válida por 8 semanas.'))
doc.build(s,onFirstPage=cb,onLaterPages=cb)
