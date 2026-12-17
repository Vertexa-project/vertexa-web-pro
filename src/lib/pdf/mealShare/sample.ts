// Dados SINTÉTICOS (nomes e valores inventados para o layout; não são da TACO nem de paciente real) para o PDF de exemplo e os testes (Quadro #3181).
import type { Food, ShareItem, ShareMeal, SharePlan } from "@/lib/domain/mealShare/types";
import { normalizeName } from "@/lib/domain/mealShare/normalize";

const F: Food[] = [];
function food(id: string, name: string, emoji: string, kcal: number | null, p = 0, c = 0, g = 0, over: Partial<Food> = {}): string {
  F.push({ id, name, source: "TACO", taco_name: null, category: null, brand: null, emoji, household_default: null, grams_per_unit: null, base_unit: "g", kcal_100: kcal, protein_100: kcal == null ? null : p, carb_100: kcal == null ? null : c, fat_100: kcal == null ? null : g, name_norm: normalizeName(name), ...over });
  return id;
}
const pao = food("pao", "Pão francês pequeno", "🥖", 300, 8, 58.6, 3.1, { grams_per_unit: 50 });
const ovo = food("ovo", "Ovos bem cozidos", "🥚", 146, 13.3, 0.6, 9.5, { grams_per_unit: 50 });
const leite = food("leite", "Leite integral", "🥛", 61.3, 3.2, 4.6, 3.3, { base_unit: "ml" });
const mamao = food("mamao", "Mamão picado", "🍈", 40, 0.5, 10.4, 0.1);
const whey = food("whey", "Whey protein", "💪", 400, 80, 8, 6, { source: "rotulo", brand: "Marca X" });
const banana = food("banana", "Banana pequena", "🍌", 97.5, 1.3, 26, 0.1, { grams_per_unit: 80 });
const aveia = food("aveia", "Aveia em flocos", "🌾", 392, 13.9, 66.6, 8.5);
const frango = food("frango", "Frango bem cozido", "🍗", 158.6, 32, 0, 2.5);
const arroz = food("arroz", "Arroz cozido", "🍚", 128, 2.5, 28.1, 0.2);
const feijao = food("feijao", "Feijão", "🫘", 76, 4.8, 13.6, 0.5);
const carne = food("carne", "Carne magra", "🥩", 219, 32, 0, 9);
const macarrao = food("macarrao", "Macarrão com molho simples", "🍝", 102, 3.5, 20, 1);
const peixe = food("peixe", "Peixe", "🐟", 128, 25, 0, 3);
const batata = food("batata", "Batata inglesa cozida", "🥔", 52, 1.2, 11.9, 0);
const legumes = food("legumes", "Legumes", "🥦", 26, 1.5, 4.5, 0.2);
const azeite = food("azeite", "Azeite ou óleo", "🫒", 880, 0, 0, 100, { base_unit: "ml" });
const laranja = food("laranja", "Laranja média", "🍊", 37, 0.9, 8.9, 0.1);
const yopro = food("yopro", "YoPRO 15 g de proteína", "🥤", 60, 6, 6, 1, { source: "rotulo", brand: "Marca Y" });
const rap = food("rap", "Rap10", "🌯", 292, 8, 55, 4, { source: "rotulo", brand: "Marca Z" });
const queijo = food("queijo", "Queijo pasteurizado", "🧀", 263, 20, 2, 19);
const veg = food("veg", "Vegetais higienizados", "🥬", 27, 2, 4, 0.2);
const hamb = food("hamb", "Hambúrguer de carne magra", "🥩", 180, 22, 2, 9);
const paoh = food("paoh", "Pão de hambúrguer pequeno", "🍔", 290, 8, 50, 5, { grams_per_unit: 50 });
const frdes = food("frdes", "Frango desfiado pronto", "🍗", 158.6, 32, 0, 2.5);
food("barra", "Barra de cereal sem rótulo", "🍫", null, 0, 0, 0, { source: "rotulo", brand: "Marca W" });

export const SAMPLE_PLAN_FOODS: Food[] = F;

let n = 0;
const it = (alimento: string | null, nome: string, quantidade: number | null, unidade: "g" | "ml" | "un", medida: string): ShareItem => ({ id: `s${n++}`, alimento_id: alimento, nome, quantidade, unidade, medida_caseira: medida });
const opt = (letra: string, nome: string, itens: ShareItem[], observacao?: string, ordem = letra.charCodeAt(0) - 65) => ({ letra, nome, incluida: true, ordem, itens, ...(observacao ? { observacao } : {}) });
const meal = (id: string, nome: string, horario: string, emoji: string, ordem: number, opcoes: ShareMeal["opcoes"], comuns: ShareItem[] = [], extra = false): ShareMeal => ({ id, nome, horario, emoji, ordem, itens_comuns: comuns, opcoes, ...(extra ? { extra: true } : {}) });

export const SAMPLE_PLAN: SharePlan = {
  versao: 1,
  paciente_nome: "Ana Exemplo",
  saudacao: "Seu plano, Ana 👋",
  faixa_kcal_min: 1700,
  faixa_kcal_max: 1800,
  refeicoes: [
    meal("cafe", "Café da manhã", "07:00", "☕️", 0, [
      opt("A", "Pão com ovos", [it(pao, "Pão francês pequeno", 1, "un", "1 unidade ou 2 fatias de integral"), it(ovo, "Ovos bem cozidos", 2, "un", "2 unidades, ou mexidos"), it(leite, "Leite integral", 150, "ml", "¾ de copo"), it(mamao, "Mamão picado", 150, "g", "1 xícara")]),
      opt("B", "Mingau de aveia", [it(leite, "Leite integral", 200, "ml", "1 copo"), it(whey, "Whey protein", 20, "g", "1 medidor (confira)"), it(banana, "Banana pequena", 1, "un", "1 unidade"), it(aveia, "Aveia em flocos", 40, "g", "4 col. de sopa rasas")], "Cozinhe a aveia no leite e misture o whey quando amornar."),
    ]),
    meal("almoco", "Almoço", "12:30", "🍽️", 1, [
      opt("A", "Frango, arroz e feijão", [it(frango, "Frango bem cozido", 70, "g", "1 filé pequeno ou 3 col. cheias"), it(arroz, "Arroz cozido", 100, "g", "4 colheres de sopa"), it(feijao, "Feijão", 70, "g", "3 a 4 colheres de sopa")]),
      opt("B", "Carne e macarrão", [it(carne, "Carne magra", 80, "g", "1 bife pequeno ou 3 col. cheias"), it(macarrao, "Macarrão com molho simples", 150, "g", "1 xícara")], "Sem feijão nesta opção."),
      opt("C", "Peixe e batata", [it(peixe, "Peixe", 95, "g", "1 filé pequeno"), it(batata, "Batata inglesa cozida", 150, "g", "5 colheres cheias")], "Em outro horário, some 150 ml de leite e ½ banana pequena."),
    ], [it(legumes, "Legumes", 90, "g", "3 a 4 colheres"), it(azeite, "Azeite ou óleo", 5, "ml", "1 col. de chá no total"), it(laranja, "Laranja média", 130, "g", "agora ou depois")]),
    meal("lanche", "Lanche da tarde", "16:00", "🍌", 2, [
      opt("A", "YoPRO, banana e aveia", [it(yopro, "YoPRO 15 g de proteína", 250, "g", "1 unidade (rótulo)"), it(banana, "Banana pequena", 1, "un", "1 unidade"), it(aveia, "Aveia em flocos", 30, "g", "3 col. de sopa rasas")]),
      opt("B", "Vitamina de whey", [it(leite, "Leite integral", 150, "ml", "¾ de copo"), it(whey, "Whey protein", 20, "g", "1 medidor (confira)"), it(banana, "Banana pequena", 1, "un", "1 unidade"), it(aveia, "Aveia em flocos", 30, "g", "3 col. de sopa rasas")], "Bata tudo e prepare perto da hora de tomar."),
    ]),
    meal("jantar", "Jantar", "20:00", "🌙", 3, [
      opt("A", "Rap10 recheado", [it(rap, "Rap10", 65, "g", "2 discos pequenos (rótulo)"), it(frdes, "Frango desfiado pronto", 70, "g", "3 colheres cheias"), it(queijo, "Queijo pasteurizado", 30, "g", "2 fatias finas"), it(veg, "Vegetais higienizados", 30, "g", "à vontade"), it(laranja, "Laranja média", 130, "g", "agora ou depois")]),
      opt("B", "Hambúrguer caseiro", [it(paoh, "Pão de hambúrguer pequeno", 1, "un", "1 unidade"), it(hamb, "Hambúrguer de carne magra", 90, "g", "bem cozido por dentro"), it(queijo, "Queijo pasteurizado", 20, "g", "1 fatia fina"), it(veg, "Vegetais higienizados", 30, "g", "à vontade"), it(laranja, "Laranja média", 130, "g", "agora ou depois")]),
    ]),
    meal("leite", "Leite extra", "", "🥛", 4, [opt("A", "", [it(leite, "Leite integral", 150, "ml", "No horário que preferir. Pode dividir em duas vezes.")])], [], true),
  ],
  orientacoes: [
    { id: "g1", emoji: "💧", titulo: "Água", texto: "Mais de 2 L por dia, em pequenos goles. Ajuste ao calor e ao exercício.", ordem: 0, refeicao_id: null },
    { id: "g2", emoji: "🏃‍♀️", titulo: "Vai treinar cedo?", texto: "Coma a fruta ou parte do pão antes e complete depois. Com enjoo ou tontura, ajuste o horário do treino.", ordem: 1, refeicao_id: "cafe" },
    { id: "g3", emoji: "🥄", titulo: "Use seus utensílios", texto: "Colher de sopa = 15 ml, xícara = 240 ml, copo de leite = 200 ml. Confira as porções uma vez e fotografe seu prato.", ordem: 2, refeicao_id: null },
    { id: "g4", emoji: "🤢", titulo: "Nos dias de enjoo", texto: "Prefira preparações frias ou mornas, com pouco cheiro, em porções menores. Beba água entre as refeições.", ordem: 3, refeicao_id: null },
    { id: "g5", emoji: "🧼", titulo: "Cuidados na cozinha", texto: "Higienize vegetais, cozinhe bem carnes e ovos. Prefira laticínios pasteurizados.", ordem: 4, refeicao_id: null },
    { id: "g6", emoji: "📞", titulo: "Quando falar com a equipe", texto: "Fome persistente, perda de peso ou pouca disposição. Retorno em 4 a 6 semanas.", ordem: 5, refeicao_id: null },
  ],
  rodape: { profissional_nome: "Dra. Exemplo Silva", registro: "CRN 0000" },
};
