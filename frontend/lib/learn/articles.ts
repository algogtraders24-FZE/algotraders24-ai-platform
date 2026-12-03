// lib/learn/articles.ts
// Learning articles (/learn/<slug>): long-lived answers to questions traders search for. Content is data, so a test can check links,
// lengths and arithmetic. A new article goes live only when its pull request is merged: that is the owner's approval step.
// Education only: arithmetic and definitions, no signals, no promises.

/** A paragraph is plain text with optional internal links: ["See the ", { text: "calculator", href: "/tools/..." }, "."]. */
export type Inline = string | { text: string; href: string };

export type Block =
  | { type: "p"; text: Inline[] }
  | { type: "h2"; text: string }
  | { type: "list"; items: Inline[][] }
  | { type: "table"; caption: string; head: string[]; rows: string[][] };

export interface LearnArticle {
  slug: string;
  title: string; // <title> and H1 (60 characters or fewer)
  description: string; // meta description (70-155)
  summary: string; // the short answer, shown under the title and on the index card
  updated: string; // yyyy-mm-dd
  blocks: Block[];
  faq: { q: string; a: string }[];
  /** A video of ours on the same topic (YouTube link). */
  video?: { url: string; title: string };
}

const p = (...text: Inline[]): Block => ({ type: "p", text });
const h2 = (text: string): Block => ({ type: "h2", text });
const link = (text: string, href: string): Inline => ({ text, href });

export const LEARN_ARTICLES: readonly LearnArticle[] = [
  {
    slug: "one-pip-in-gold-xauusd-lot-size",
    title: "How Much Is 1 Pip in Gold? XAUUSD Lot Size Explained",
    description: "1 pip in gold (a 0.10 move) is $10 per 1.00 lot, $1 per 0.10 lot and $0.10 per 0.01 lot. See the table, worked examples and a lot size method.",
    summary: "With the common definition of a gold pip as a 0.10 price move and a lot of 100 ounces, 1 pip is worth 10 dollars for 1.00 lot, 1 dollar for 0.10 lot and 10 cents for 0.01 lot.",
    updated: "2026-12-04",
    blocks: [
      h2("The three facts behind the number"),
      {
        type: "list",
        items: [
          ["Gold (XAUUSD) is priced in US dollars per ounce."],
          ["One standard lot is 100 ounces at most brokers."],
          ["A gold pip is usually counted as a 0.10 move in the price."],
        ],
      },
      p("So one pip on one lot is 0.10 x 100 ounces = 10 dollars. A full 1.00 move in the price is 100 dollars per lot."),
      h2("Gold pip value by lot size"),
      {
        type: "table",
        caption: "Contract of 100 ounces per lot, pip of 0.10, account in US dollars.",
        head: ["Lot size", "Ounces", "1 pip (0.10)", "1.00 price move", "10.00 price move"],
        rows: [
          ["1.00", "100", "$10.00", "$100", "$1,000"],
          ["0.10", "10", "$1.00", "$10", "$100"],
          ["0.01", "1", "$0.10", "$1", "$10"],
        ],
      },
      p("For any other lot size, use the ", link("XAUUSD pip value calculator", "/tools/pip-value-calculator"), "."),
      h2("Check your broker before you rely on it"),
      p("Pip is a habit of speech, not a fixed standard for gold. Some traders and platforms count 0.01 as one pip, which is ten times smaller: 1 dollar per pip for one lot. Some accounts also use a contract size other than 100 ounces."),
      p("In MetaTrader 5, right-click the gold symbol in Market Watch, choose Specification and read Contract size. Whatever name you give the step, the money value of a price move is: price move x contract size x lots."),
      h2("Worked example: a 5.00 move on 0.10 lot"),
      p("A position of 0.10 lot is 10 ounces. Gold is bought at 4,000.00. At 4,005.00 the difference is 5.00 x 10 = 50 dollars. At 3,995.00 it is 50 dollars the other way. Both figures are before spread, commission and swap."),
      p("Costs use the same arithmetic. A spread of 0.20 on 0.10 lot is 0.20 x 10 = 2 dollars."),
      h2("How to choose the lot size from your risk"),
      p("Decide the money you accept to lose first, then work back to the lot size:"),
      {
        type: "list",
        items: [
          ["Risk amount = balance x risk percent. On 1,000 dollars at 1 percent that is 10 dollars."],
          ["Loss per 1.00 lot at your stop = stop distance x 100. A stop 5.00 away is 500 dollars."],
          ["Lot size = risk amount / loss per lot = 10 / 500 = 0.02 lot."],
          ["Round down to your broker's step. A stop 8.00 away gives 0.0125 lot, so 0.01."],
        ],
      },
      p("If the result is smaller than the minimum lot (often 0.01), the stop is too wide for that risk amount. The ", link("position size calculator", "/tools/position-size-calculator"), " does the same steps. A stop is not a guarantee: in a fast market the exit price can be worse than the one you set."),
      h2("How far does gold move?"),
      p("The pip value tells you what a move costs, not how large moves are. The ", link("gold market page", "/markets/gold"), " shows the expected 12 and 24 hour range and how often past ranges held, so you can compare a stop distance with what is usual at the moment."),
    ],
    faq: [
      { q: "How much is 100 pips in gold?", a: "With a 0.10 pip, 100 pips is a 10.00 move in the price. That is 1,000 dollars on 1.00 lot, 100 dollars on 0.10 lot and 10 dollars on 0.01 lot." },
      { q: "What is 0.01 lot in gold?", a: "It is 1 ounce when the contract is 100 ounces per lot. Every 1.00 move in the gold price changes the result by 1 dollar." },
      { q: "Is a pip the same as a point?", a: "Not always. Many platforms show a point as the smallest price step, often 0.01 on gold, while a pip is often taken as 0.10. Check the symbol specification." },
    ],
    video: { url: "https://youtu.be/Ytl8sh0efpo", title: "Position Sizing on Gold | Advanced Trader, Lesson 9" },
  },
];

export const learnArticle = (slug: string): LearnArticle | undefined => LEARN_ARTICLES.find((a) => a.slug === slug);

/** The plain words of a paragraph or list item (links keep their text). */
export const inlineText = (parts: readonly Inline[]): string => parts.map((x) => (typeof x === "string" ? x : x.text)).join("");
