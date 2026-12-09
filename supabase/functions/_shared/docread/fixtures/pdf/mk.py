from reportlab.lib.pagesizes import A4
from reportlab.platypus import SimpleDocTemplate, Paragraph, Table, TableStyle, Spacer, PageBreak
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.lib import colors
st=getSampleStyleSheet(); sm=st['BodyText'].clone('sm'); sm.fontSize=8; sm.leading=10
H=lambda t:Paragraph(t,st['Heading2'])
P=lambda t:Paragraph(t,sm)
def tbl(rows,widths,head):
    data=[[P('<b>%s</b>'%c) for c in head]]+[[P(c) for c in r] for r in rows]
    t=Table(data,colWidths=widths,repeatRows=1)
    t.setStyle(TableStyle([('GRID',(0,0),(-1,-1),0.4,colors.grey),('BACKGROUND',(0,0),(-1,0),colors.HexColor('#1f6f5c')),('VALIGN',(0,0),(-1,-1),'TOP')]))
    return t
doc=SimpleDocTemplate('plano_alimentar_emagrecimento_7_dias.pdf',pagesize=A4)
s=[Paragraph('Plano alimentar para emagrecimento',st['Title']),
 P('7 dias com variação. Cada prato tem código, quantidades e kcal por porção. Pesos dos alimentos preparados.'),
 H('Seu cardápio semanal'),
 tbl([['Segunda','B1 - Vitamina banana','J2 - Arroz, frango e feijão','L1 - Iogurte com fruta','C1 - Sopa de legumes','1.715'],
      ['Terça','B2 - Ovos e pão','J1 - Carne moída com legumes','L2 - Frutas','C2 - Omelete','1.680'],
      ['Quarta','B1 - Vitamina banana','J3 - Omelete com arroz','L1 - Iogurte com fruta','C1 - Sopa de legumes','1.702']],
     [50,90,110,90,90,40],['Dia','Café','Almoço','Lanche','Jantar','kcal']),
 H('Como trocar refeições'),
 P('Troque um prato por outro do mesmo grupo (B = café, J = almoço, C = jantar). Mantenha as quantidades.'),
 PageBreak(),
 H('Café da manhã'),
 tbl([['B1 - Vitamina banana','Whey 30 g, Banana 100 g, Aveia 40 g, Leite desnatado 250 ml','453'],
      ['B2 - Ovos e pão','Ovos 2 un, Pão integral 2 fatias, Queijo minas frescal 30 g, Mamão 100 g, Café sem açúcar se tolerado','412']],
     [105,215,38],['Código / prato','Ingredientes (quantidade)','kcal']),
 H('Almoço'),
 tbl([['J2 - Arroz, frango e feijão','Arroz cozido 120 g, Frango grelhado 150 g, Feijão 100 g, Legumes 150 g, Azeite 5 g','591'],
      ['J3 - Omelete com arroz','Ovos 3 un, Queijo minas frescal 40 g, Arroz cozido 120 g, Tomate e folhas 150 g, Azeite 5 g','558'],
      ['J4 - Carne moída com arroz','Carne moída 120 g, Arroz e feijão 150 g, Legumes 100 g, Azeite 5 g','672']],
     [105,215,38],['Código / prato','Ingredientes (quantidade)','kcal']),
 H('Lanche'),
 tbl([['L1 - Iogurte com fruta','Iogurte natural 170 g, Banana 60 g, Granola 20 g','210'],['L2 - Frutas','Maçã 150 g, Castanhas 15 g','165']],[105,215,38],['Código / prato','Ingredientes (quantidade)','kcal']),
 H('Jantar'),
 tbl([['C1 - Sopa de legumes','Legumes variados 300 g, Frango desfiado 100 g, Azeite 5 g','330'],
      ['C2 - Omelete','Ovos 2 un, Claras 2 un, Salada à vontade','280']],
     [105,215,38],['Código / prato','Ingredientes (quantidade)','kcal'])]
doc.build(s)
