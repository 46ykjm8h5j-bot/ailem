/**
 * The ONLY place sample content may live. Every section that renders anything
 * from here must show the "Sample" label. Text is referenced by translation key.
 */
import type { Dict } from "@/i18n/en";

type Key = keyof Dict;
export type Tone = "mint" | "blue" | "peach" | "lavender";
export type Person = { id: string; name: string; initials: string; tone: Tone };

export const currentUser: Person = { id: "leyla", name: "Emma", initials: "E", tone: "mint" };
export const family: Person[] = [
  currentUser,
  { id: "rashad", name: "James", initials: "J", tone: "blue" },
  { id: "ali", name: "Oliver", initials: "O", tone: "peach" },
];

export const moments = [
  { personId: "rashad", isNew: true },
  { personId: "ali", isNew: false },
];

export type Scope = "me" | "family";
export type SampleEvent = {
  id: string;
  time: string;
  titleKey: Key;
  personId?: string;
  marker: "forest" | "accent" | "orb";
};
export type SampleItem = { id: string; labelKey: Key; done: boolean };

export const events: Record<Scope, SampleEvent[]> = {
  me: [
    {
      id: "e1",
      time: "10:00",
      titleKey: "sample.event.meeting",
      personId: "leyla",
      marker: "forest",
    },
    { id: "e2", time: "16:45", titleKey: "sample.event.pickup", personId: "ali", marker: "orb" },
  ],
  family: [
    {
      id: "e3",
      time: "17:30",
      titleKey: "sample.event.football",
      personId: "ali",
      marker: "accent",
    },
    { id: "e4", time: "19:00", titleKey: "sample.event.dinner", marker: "forest" },
  ],
};

export const tasks: Record<Scope, SampleItem[]> = {
  me: [
    { id: "t1", labelKey: "sample.task.dentist", done: false },
    { id: "t2", labelKey: "sample.task.bill", done: false },
    { id: "t3", labelKey: "sample.task.school", done: false },
  ],
  family: [
    { id: "t4", labelKey: "sample.task.plants", done: false },
    { id: "t5", labelKey: "sample.task.bag", done: false },
    { id: "t6", labelKey: "sample.task.trip", done: false },
  ],
};

export const groceries: Record<Scope, SampleItem[]> = {
  me: [
    { id: "g1", labelKey: "sample.grocery.milk", done: false },
    { id: "g2", labelKey: "sample.grocery.bread", done: false },
    { id: "g3", labelKey: "sample.grocery.apples", done: false },
    { id: "g4", labelKey: "sample.grocery.coffee", done: false },
  ],
  family: [
    { id: "g5", labelKey: "sample.grocery.eggs", done: false },
    { id: "g6", labelKey: "sample.grocery.chicken", done: false },
    { id: "g7", labelKey: "sample.grocery.rice", done: false },
    { id: "g8", labelKey: "sample.grocery.tomatoes", done: false },
  ],
};

export const personById = (id?: string) => family.find((p) => p.id === id);

/** Map tab sample: positions are % of the placeholder map surface. */
export type ShareState = "sharing" | "paused" | "off" | "stale";
export type MapMember = {
  personId: string;
  x: number;
  y: number;
  battery: number;
  state: ShareState;
  statusKey: Key;
};
export const mapMembers: MapMember[] = [
  {
    personId: "leyla",
    x: 34,
    y: 40,
    battery: 82,
    state: "sharing",
    statusKey: "sample.map.leylaStatus",
  },
  {
    personId: "rashad",
    x: 72,
    y: 32,
    battery: 46,
    state: "sharing",
    statusKey: "sample.map.rashadStatus",
  },
  { personId: "ali", x: 60, y: 56, battery: 18, state: "stale", statusKey: "sample.map.aliStatus" },
];
export const places: { id: "home" | "school" | "work"; labelKey: Key }[] = [
  { id: "home", labelKey: "map.place.home" },
  { id: "school", labelKey: "map.place.school" },
  { id: "work", labelKey: "map.place.work" },
];

/** AI tab: scripted sample conversations (Ayla is not connected). */
export type ScriptId = "week" | "grocery" | "generic";
export const aiScripts: Record<ScriptId, { replyKey: Key; action?: boolean }> = {
  week: { replyKey: "sample.ai.weekReply" },
  grocery: { replyKey: "sample.ai.groceryReply", action: true },
  generic: { replyKey: "sample.ai.genericReply" },
};
export const pastChats: { id: string; titleKey: Key; when: string }[] = [
  { id: "c1", titleKey: "sample.ai.chat1", when: "12.11" },
  { id: "c2", titleKey: "sample.ai.chat2", when: "09.11" },
  { id: "c3", titleKey: "sample.ai.chat3", when: "02.11" },
  { id: "c4", titleKey: "sample.ai.chat4", when: "28.10" },
];

/** Calendar preview dates are literal samples, not generated recurrence. */
export type CalendarCategory =
  "sport" | "school" | "family" | "health" | "home" | "celebration" | "other";
export type CalendarVisibility = "private" | "family" | "selected";
export type CalendarEvent = {
  id: string;
  date: string;
  start: number;
  end: number;
  titleKey: Key;
  placeKey: Key;
  participants: string[];
  category: CalendarCategory;
  visibility: CalendarVisibility;
  allDay?: boolean;
  recurring?: boolean;
};
export const calendarInitialDate = "2026-11-28";
export const calendarEvents: CalendarEvent[] = [
  {
    id: "football",
    date: "2026-11-28",
    start: 1050,
    end: 1110,
    titleKey: "sample.event.football",
    placeKey: "cal.sportsPlace",
    participants: ["ali", "leyla"],
    category: "sport",
    visibility: "family",
  },
  {
    id: "boxing",
    date: "2026-11-28",
    start: 1080,
    end: 1140,
    titleKey: "cal.boxing",
    placeKey: "cal.sportsPlace",
    participants: ["leyla"],
    category: "sport",
    visibility: "family",
  },
  {
    id: "teacher",
    date: "2026-11-27",
    start: 900,
    end: 945,
    titleKey: "cal.meeting",
    placeKey: "map.place.school",
    participants: ["rashad"],
    category: "school",
    visibility: "selected",
  },
  {
    id: "dinner",
    date: "2026-11-28",
    start: 1170,
    end: 1230,
    titleKey: "sample.event.dinner",
    placeKey: "map.place.home",
    participants: ["leyla", "rashad", "ali"],
    category: "family",
    visibility: "family",
  },
  {
    id: "doctor",
    date: "2026-11-25",
    start: 600,
    end: 645,
    titleKey: "cal.doctor",
    placeKey: "cal.clinic",
    participants: ["ali", "rashad"],
    category: "health",
    visibility: "selected",
  },
  {
    id: "birthday",
    date: "2026-11-29",
    start: 0,
    end: 1440,
    titleKey: "cal.birthday",
    placeKey: "map.place.home",
    participants: ["leyla", "rashad", "ali"],
    category: "celebration",
    visibility: "family",
    allDay: true,
  },
  {
    id: "shopping",
    date: "2026-11-26",
    start: 1020,
    end: 1080,
    titleKey: "cal.shopping",
    placeKey: "cal.market",
    participants: ["leyla", "rashad"],
    category: "home",
    visibility: "family",
    recurring: true,
  },
  {
    id: "private",
    date: "2026-11-28",
    start: 540,
    end: 585,
    titleKey: "cal.personal",
    placeKey: "map.place.home",
    participants: ["leyla"],
    category: "other",
    visibility: "private",
  },
];
export const calendarSummary = { lastWeek: 6, nextWeek: 5, birthdays: 1, tasks: 3 };

/** Finance is a manually tracked design preview. ALL amounts are integer qəpik. */
export type FinanceScope = "personal" | "family";
export type FinanceCategory =
  | "housing"
  | "groceries"
  | "transport"
  | "restaurants"
  | "education"
  | "pets"
  | "entertainment"
  | "shopping"
  | "other";
export type FinanceBudget = {
  id: string;
  category: FinanceCategory;
  spent: number;
  limit: number;
  familyBudget?: boolean;
};
export type FinanceBill = {
  id: string;
  titleKey: Key;
  amount: number;
  due: string;
  frequency: "monthly" | "yearly";
  status: "paid" | "dueSoon" | "overdue";
  category: FinanceCategory;
};
export type FinanceGoal = {
  id: string;
  titleKey: Key;
  saved: number;
  target: number;
  shared: boolean;
};
export type FinanceTransaction = {
  id: string;
  titleKey: Key;
  amount: number;
  type: "expense" | "income";
  category: FinanceCategory;
  date: string;
  who: string;
};
export type FinanceSnapshot = {
  balance: number;
  income: number;
  expenses: number;
  changePercent: number;
  budgets: FinanceBudget[];
  bills: FinanceBill[];
  goals: FinanceGoal[];
  breakdown: { category: FinanceCategory; amount: number }[];
  trend: number[];
  transactions: FinanceTransaction[];
};
export const financeLargeMinor = 1_000_000_000_000;
export const financeMonths = ["2026-10", "2026-11", "2026-12"];
export const financeInitialMonth = "2026-11";
const personalFinance: FinanceSnapshot = {
  balance: 230000,
  income: 280000,
  expenses: 142500,
  changePercent: -8,
  budgets: [
    { id: "groceries", category: "groceries", spent: 32000, limit: 40000 },
    { id: "transport", category: "transport", spent: 9000, limit: 15000 },
    { id: "restaurants", category: "restaurants", spent: 16500, limit: 15000 },
  ],
  bills: [
    {
      id: "internet",
      titleKey: "fin.sample.internet",
      amount: 2500,
      due: "2026-11-30",
      frequency: "monthly",
      status: "dueSoon",
      category: "housing",
    },
    {
      id: "music",
      titleKey: "fin.sample.music",
      amount: 1800,
      due: "2026-11-24",
      frequency: "monthly",
      status: "paid",
      category: "entertainment",
    },
    {
      id: "phone",
      titleKey: "fin.sample.phone",
      amount: 2200,
      due: "2026-11-20",
      frequency: "monthly",
      status: "overdue",
      category: "other",
    },
  ],
  goals: [
    { id: "camera", titleKey: "fin.sample.camera", saved: 45000, target: 120000, shared: false },
    { id: "trip", titleKey: "fin.sample.trip", saved: 160000, target: 300000, shared: true },
  ],
  breakdown: [
    { category: "housing", amount: 75000 },
    { category: "groceries", amount: 32000 },
    { category: "transport", amount: 9000 },
    { category: "restaurants", amount: 16500 },
    { category: "other", amount: 10000 },
  ],
  trend: [35000, 52000, 31000, 24500],
  transactions: [
    {
      id: "market",
      titleKey: "fin.sample.market",
      amount: 6850,
      type: "expense",
      category: "groceries",
      date: "2026-11-28",
      who: "leyla",
    },
    {
      id: "cafe",
      titleKey: "fin.sample.cafe",
      amount: 2450,
      type: "expense",
      category: "restaurants",
      date: "2026-11-28",
      who: "leyla",
    },
    {
      id: "taxi",
      titleKey: "fin.sample.taxi",
      amount: 1230,
      type: "expense",
      category: "transport",
      date: "2026-11-27",
      who: "leyla",
    },
    {
      id: "salary",
      titleKey: "fin.sample.salary",
      amount: 280000,
      type: "income",
      category: "other",
      date: "2026-11-25",
      who: "leyla",
    },
  ],
};
const familyFinance: FinanceSnapshot = {
  balance: 435000,
  income: 520000,
  expenses: 365000,
  changePercent: 12,
  budgets: [
    { id: "familyBudget", category: "other", spent: 365000, limit: 400000, familyBudget: true },
    { id: "groceries", category: "groceries", spent: 92000, limit: 110000 },
    { id: "housing", category: "housing", spent: 140000, limit: 180000 },
    { id: "education", category: "education", spent: 65000, limit: 60000 },
  ],
  bills: [
    {
      id: "electricity",
      titleKey: "fin.sample.electricity",
      amount: 8500,
      due: "2026-11-30",
      frequency: "monthly",
      status: "dueSoon",
      category: "housing",
    },
    {
      id: "rent",
      titleKey: "fin.sample.rent",
      amount: 140000,
      due: "2026-11-26",
      frequency: "monthly",
      status: "paid",
      category: "housing",
    },
    {
      id: "school",
      titleKey: "fin.sample.school",
      amount: 65000,
      due: "2026-11-25",
      frequency: "monthly",
      status: "overdue",
      category: "education",
    },
  ],
  goals: [
    {
      id: "emergency",
      titleKey: "fin.sample.emergency",
      saved: 95000,
      target: 200000,
      shared: false,
    },
    { id: "trip", titleKey: "fin.sample.trip", saved: 160000, target: 300000, shared: true },
  ],
  breakdown: [
    { category: "housing", amount: 140000 },
    { category: "groceries", amount: 92000 },
    { category: "education", amount: 65000 },
    { category: "transport", amount: 26000 },
    { category: "other", amount: 42000 },
  ],
  trend: [90000, 72000, 110000, 93000],
  transactions: [
    {
      id: "market",
      titleKey: "fin.sample.market",
      amount: 12540,
      type: "expense",
      category: "groceries",
      date: "2026-11-28",
      who: "rashad",
    },
    {
      id: "school",
      titleKey: "fin.sample.school",
      amount: 65000,
      type: "expense",
      category: "education",
      date: "2026-11-27",
      who: "leyla",
    },
    {
      id: "rent",
      titleKey: "fin.sample.rent",
      amount: 140000,
      type: "expense",
      category: "housing",
      date: "2026-11-26",
      who: "rashad",
    },
    {
      id: "salary",
      titleKey: "fin.sample.salary",
      amount: 520000,
      type: "income",
      category: "other",
      date: "2026-11-25",
      who: "rashad",
    },
  ],
};
// All monthly preview content is assembled here, never during a page visit.
const financeMonthSample = (
  base: FinanceSnapshot,
  month: string,
  balance: number,
  income: number,
  expenses: number,
): FinanceSnapshot => ({
  ...base,
  balance,
  income,
  expenses,
  changePercent: month === "2026-12" ? (base === personalFinance ? -12 : -15) : base.changePercent,
  breakdown: base.breakdown.map((row, index) => ({
    ...row,
    amount: row.amount + (index === 0 ? expenses - base.expenses : 0),
  })),
  trend: base.trend.map((value, index) => value + (index === 0 ? expenses - base.expenses : 0)),
  budgets: base.budgets.map((budget) => ({
    ...budget,
    spent: budget.familyBudget
      ? expenses
      : budget.category === "housing"
        ? budget.spent + expenses - base.expenses
        : budget.spent,
  })),
  bills: base.bills.map((bill) => ({ ...bill, due: `${month}${bill.due.slice(7)}` })),
  transactions: base.transactions.map((transaction) => ({
    ...transaction,
    amount: transaction.type === "income" ? income : transaction.amount,
    date: `${month}${transaction.date.slice(7)}`,
  })),
});
export const financeSnapshots: Record<FinanceScope, Record<string, FinanceSnapshot>> = {
  personal: {
    "2026-10": financeMonthSample(personalFinance, "2026-10", 92500, 255000, 154891),
    "2026-11": personalFinance,
    "2026-12": financeMonthSample(personalFinance, "2026-12", 255000, 290000, 125000),
  },
  family: {
    "2026-10": financeMonthSample(familyFinance, "2026-10", 280000, 490000, 325893),
    "2026-11": familyFinance,
    "2026-12": financeMonthSample(familyFinance, "2026-12", 487000, 535000, 312000),
  },
};
export const financeInsightKeys: Key[] = ["fin.sample.insight1", "fin.sample.insight2"];

/** Youth preview: literal samples only, never saved or interpreted as real school data. */
export const youthPerson = family.find((person) => person.id === "ali") ?? currentUser;
export type SchoolSubject = "math" | "language" | "science" | "art" | "sport";
export type HomeworkStatus = "todo" | "done" | "overdue";
export type Homework = {
  id: string;
  titleKey: Key;
  descriptionKey: Key;
  subject: SchoolSubject;
  due: string;
  status: HomeworkStatus;
};
export const schoolHomework: Homework[] = [
  {
    id: "fractions",
    titleKey: "youth.sample.homework1",
    descriptionKey: "youth.sample.description",
    subject: "math",
    due: "2026-11-28",
    status: "todo",
  },
  {
    id: "reading",
    titleKey: "youth.sample.homework2",
    descriptionKey: "youth.sample.readDescription",
    subject: "language",
    due: "2026-11-28",
    status: "todo",
  },
  {
    id: "plant",
    titleKey: "youth.sample.homework3",
    descriptionKey: "youth.sample.scienceDescription",
    subject: "science",
    due: "2026-11-27",
    status: "overdue",
  },
];
export const youthSchedule: { id: string; time: string; titleKey: Key }[] = [
  { id: "football", time: "17:30", titleKey: "sample.event.football" },
  { id: "dinner", time: "19:00", titleKey: "sample.event.dinner" },
];
export const youthTasks: SampleItem[] = [
  { id: "bag", labelKey: "youth.sample.task1", done: false },
  { id: "plants", labelKey: "youth.sample.task2", done: false },
  { id: "book", labelKey: "youth.sample.task3", done: false },
];
export const schoolWeek: { day: 1 | 2 | 3 | 4 | 5; subjects: SchoolSubject[] }[] = [
  { day: 1, subjects: ["math", "language", "art"] },
  { day: 2, subjects: ["science", "math", "sport"] },
  { day: 3, subjects: ["language", "science", "art"] },
  { day: 4, subjects: ["math", "language", "sport"] },
  { day: 5, subjects: ["science", "art", "language"] },
];
export const schoolExams: { id: string; titleKey: Key; subject: SchoolSubject; date: string }[] = [
  { id: "math", titleKey: "youth.sample.exam", subject: "math", date: "2026-12-02" },
  { id: "science", titleKey: "youth.sample.exam2", subject: "science", date: "2026-12-07" },
];
export const studySteps: Key[] = [
  "youth.sample.study1",
  "youth.sample.study2",
  "youth.sample.study3",
];
export const schoolMore: {
  id: "projects" | "teacher" | "activities" | "achievements";
  contentKey: Key;
  date: string;
}[] = [
  { id: "projects", contentKey: "youth.sample.project", date: "2026-12-04" },
  { id: "teacher", contentKey: "youth.sample.teacher", date: "2026-12-01" },
  { id: "activities", contentKey: "youth.sample.activity", date: "2026-11-28" },
  { id: "achievements", contentKey: "youth.sample.achievement", date: "2026-11-26" },
];
export const youthMoney = {
  balance: 8500,
  allowance: 5000,
  received: 6500,
  spending: 1800,
  savings: 12000,
  goals: [
    {
      id: "bike",
      titleKey: "youth.sample.goal" as Key,
      saved: 12000,
      target: 30000,
      shared: false,
    },
    { id: "art", titleKey: "youth.sample.goal2" as Key, saved: 1500, target: 5000, shared: false },
  ],
  transactions: [
    {
      id: "allowance",
      titleKey: "money.allowance" as Key,
      amount: 5000,
      type: "income" as const,
      category: "other" as const,
      date: "2026-11-28",
      who: "ali",
    },
    {
      id: "pencils",
      titleKey: "youth.sample.pencils" as Key,
      amount: 800,
      type: "expense" as const,
      category: "shopping" as const,
      date: "2026-11-27",
      who: "ali",
    },
    {
      id: "book",
      titleKey: "youth.sample.book" as Key,
      amount: 1000,
      type: "expense" as const,
      category: "education" as const,
      date: "2026-11-26",
      who: "ali",
    },
  ],
};
export type PurchaseStatus =
  "waiting" | "question" | "alternative" | "approved" | "declined" | "bought";
export type PurchaseRequest = {
  id: string;
  titleKey: Key;
  amount: number;
  status: PurchaseStatus;
  responseKey?: Key;
};
export const purchaseRequests: PurchaseRequest[] = [
  { id: "pencils", titleKey: "youth.sample.pencils", amount: 1200, status: "waiting" },
  {
    id: "bag",
    titleKey: "youth.sample.bag",
    amount: 4500,
    status: "question",
    responseKey: "youth.sample.question",
  },
  {
    id: "headphones",
    titleKey: "youth.sample.headphones",
    amount: 6000,
    status: "alternative",
    responseKey: "youth.sample.alternative",
  },
  { id: "sketchbook", titleKey: "youth.sample.sketchbook", amount: 900, status: "approved" },
  {
    id: "ball",
    titleKey: "youth.sample.ball",
    amount: 3500,
    status: "declined",
    responseKey: "youth.sample.declined",
  },
  { id: "book", titleKey: "youth.sample.book", amount: 1000, status: "bought" },
];
