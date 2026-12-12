/**
 * Frase do dia (tela Hoje): crescimento, vendas, disciplina e evolução.
 * Lista fixa, embutida no app (poucos KB, funciona sem internet). Só entram frases com origem conhecida;
 * traduções livres para o português. Para incluir uma, acrescente ao fim da lista.
 * Fica no código do app (não no banco): zero consulta ao servidor, ~6 KB.
 */
export interface Quote { text: string; author: string; source?: string }

export const QUOTES: readonly Quote[] = [
  { text: 'O impedimento à ação faz avançar a ação. O que está no caminho torna-se o caminho.', author: 'Marco Aurélio', source: 'Meditações' },
  { text: 'Não perca mais tempo discutindo como deve ser um homem bom. Seja um.', author: 'Marco Aurélio', source: 'Meditações' },
  { text: 'A alma se tinge da cor dos seus pensamentos.', author: 'Marco Aurélio', source: 'Meditações' },
  { text: 'Se não é certo, não faça; se não é verdade, não diga.', author: 'Marco Aurélio', source: 'Meditações' },
  { text: 'Onde há grande vontade, não pode haver grande dificuldade.', author: 'Maquiavel', source: 'O Príncipe' },
  { text: 'Não há nada mais difícil de conduzir, nem de êxito mais duvidoso, do que iniciar uma nova ordem das coisas.', author: 'Maquiavel', source: 'O Príncipe' },
  { text: 'A sorte é árbitro de metade das nossas ações, mas deixa a outra metade para nós governarmos.', author: 'Maquiavel', source: 'O Príncipe' },
  { text: 'Tornamo-nos justos praticando atos justos, e corajosos praticando atos de coragem.', author: 'Aristóteles', source: 'Ética a Nicômaco' },
  { text: 'O prazer no trabalho aperfeiçoa a obra.', author: 'Aristóteles', source: 'Ética a Nicômaco' },
  { text: 'Enquanto adiamos, a vida passa.', author: 'Sêneca', source: 'Cartas a Lucílio' },
  { text: 'Não é porque as coisas são difíceis que não ousamos; é porque não ousamos que elas são difíceis.', author: 'Sêneca', source: 'Cartas a Lucílio' },
  { text: 'Nenhum vento é favorável para quem não sabe a que porto se dirige.', author: 'Sêneca', source: 'Cartas a Lucílio' },
  { text: 'Primeiro diga a si mesmo o que você quer ser; depois faça o que tem de fazer.', author: 'Epicteto', source: 'Discursos' },
  { text: 'Nenhuma grande coisa é criada de repente.', author: 'Epicteto', source: 'Discursos' },
  { text: 'Uma jornada de mil léguas começa com um único passo.', author: 'Lao-Tsé', source: 'Tao Te Ching' },
  { text: 'Investir em conhecimento rende sempre os melhores juros.', author: 'Benjamin Franklin' },
  { text: 'A única maneira de fazer um excelente trabalho é amar o que você faz.', author: 'Steve Jobs', source: 'Discurso em Stanford, 2005' },
  { text: 'Continue com fome. Continue tolo.', author: 'Steve Jobs', source: 'Discurso em Stanford, 2005' },
  { text: 'Quando algo é importante o bastante, você faz, mesmo que as chances não estejam a seu favor.', author: 'Elon Musk' },
  { text: 'Persistência é muito importante. Você não deve desistir, a menos que seja forçado a isso.', author: 'Elon Musk' },
  { text: 'Sonhar grande e sonhar pequeno dá o mesmo trabalho.', author: 'Jorge Paulo Lemann' },
  { text: 'Seus clientes mais insatisfeitos são sua maior fonte de aprendizado.', author: 'Bill Gates', source: 'A Empresa na Velocidade do Pensamento' },
  { text: 'O objetivo do marketing é tornar a venda supérflua: conhecer o cliente tão bem que o produto se venda sozinho.', author: 'Peter Drucker' },
  { text: 'Existe apenas um chefe: o cliente. Ele pode demitir todos na empresa, do presidente para baixo, simplesmente gastando seu dinheiro em outro lugar.', author: 'Sam Walton' },
  { text: 'Você pode ter tudo o que quiser na vida, se ajudar outras pessoas a conseguirem o que elas querem.', author: 'Zig Ziglar' },
  { text: 'Se tudo depende de você, você não tem um negócio, você tem um emprego turbinado.', author: 'Guilherme Benchimol', source: 'fundador da XP' },
  { text: 'A ideia era importante, mas a capacidade de executá-la, ainda mais.', author: 'Guilherme Benchimol', source: 'Na Raça' },
  { text: 'Se você faz o bem de verdade, o bem te retorna muitas vezes mais.', author: 'Guilherme Benchimol', source: 'Expert XP' },
  { text: 'Empresas de sucesso têm times famintos e pessoas humildes.', author: 'Guilherme Benchimol', source: 'Expert XP' },
  { text: 'Não existe bala de prata para ir bem no mercado financeiro.', author: 'Roberto Sallouti', source: 'CEO do BTG Pactual' },
  { text: 'Na ode à excelência, a mediocridade nem entra em pauta.', author: 'Tallis Gomes', source: 'fundador da Easy Taxi e do G4' },
  { text: 'O bom é inimigo do ótimo.', author: 'Jim Collins', source: 'Empresas Feitas para Vencer' },
  { text: 'Primeiro quem, depois o quê: coloque as pessoas certas no ônibus antes de decidir para onde ele vai.', author: 'Jim Collins', source: 'Empresas Feitas para Vencer' },
  { text: 'No momento em que você começa a se achar ótimo, você já perdeu.', author: 'Jim Collins' },
  { text: 'A negação é a zona de conforto suprema.', author: 'David Goggins', source: 'Nada Pode Me Ferir' },
  { text: 'As conversas mais importantes da sua vida são as que você terá consigo mesmo.', author: 'David Goggins', source: 'Nada Pode Me Ferir' },
  { text: 'Impressionar as pessoas é totalmente diferente de ser verdadeiramente impressionante.', author: 'Ryan Holiday', source: 'O Ego é Seu Inimigo' },
  { text: 'Ter autoridade não é o mesmo que ser uma autoridade.', author: 'Ryan Holiday', source: 'O Ego é Seu Inimigo' },
];

/** Dias desde 1970 para uma data AAAA-MM-DD (independe do fuso do aparelho). */
function dayNumber(iso: string) { return Math.floor(Date.parse(`${iso.slice(0, 10)}T12:00:00Z`) / 86_400_000); }

/** Frase do dia: a mesma o dia inteiro, outra no dia seguinte. `offset` avança com "Outra frase". */
export function quoteOfDay(iso: string, offset = 0): Quote {
  const n = QUOTES.length;
  return QUOTES[(((dayNumber(iso) + offset) % n) + n) % n];
}
