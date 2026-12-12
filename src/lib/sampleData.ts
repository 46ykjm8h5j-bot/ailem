/**
 * The ONLY place sample content may live. Every section that renders anything
 * from here must show the "Sample" label. Text is referenced by translation key.
 */
import type { Dict } from "@/i18n/en";
import type { InboxPreviewItem } from "@/lib/inboxPreview";
import type { ChatMessageItem, ChatPreviewRole, ChatThreadMeta } from "@/lib/messagesPreview";
import type { MomentGradient, MomentIllustration, MomentReactionKind } from "@/lib/momentsPreview";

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

export type SampleMomentItem = {
  id: string;
  timeAgoKey: Key;
  captionKey?: Key;
  gradient: MomentGradient;
  illustration: MomentIllustration;
  expiresHoursLeft?: number;
  isChildPost?: boolean;
};

export type SampleMomentGroup = {
  personId: string;
  isNew: boolean;
  items: SampleMomentItem[];
};

export const momentGroups: SampleMomentGroup[] = [
  {
    personId: "leyla",
    isNew: true,
    items: [
      {
        id: "mom-leyla-1",
        timeAgoKey: "mom.sample.time.2h",
        captionKey: "mom.sample.cap.tea",
        gradient: "sunrise",
        illustration: "teaTable",
        expiresHoursLeft: 21,
      },
      {
        id: "mom-leyla-2",
        timeAgoKey: "mom.sample.time.4h",
        captionKey: "mom.sample.cap.garden",
        gradient: "orchard",
        illustration: "gardenPot",
        expiresHoursLeft: 21,
      },
    ],
  },
  {
    personId: "rashad",
    isNew: true,
    items: [
      {
        id: "mom-rashad-1",
        timeAgoKey: "mom.sample.time.35m",
        captionKey: "mom.sample.cap.park",
        gradient: "meadow",
        illustration: "parkWalk",
      },
      {
        id: "mom-rashad-2",
        timeAgoKey: "mom.sample.time.2h",
        captionKey: "mom.sample.cap.sunset",
        gradient: "breeze",
        illustration: "teaTable",
      },
    ],
  },
  {
    personId: "ali",
    isNew: false,
    items: [
      {
        id: "mom-ali-1",
        timeAgoKey: "mom.sample.time.1h",
        captionKey: "mom.sample.cap.study",
        gradient: "twilight",
        illustration: "studyDesk",
        isChildPost: true,
      },
      {
        id: "mom-ali-2",
        timeAgoKey: "mom.sample.time.4h",
        captionKey: "mom.sample.cap.football",
        gradient: "meadow",
        illustration: "footballField",
        isChildPost: true,
      },
    ],
  },
];

export type SampleMomentViewer = {
  personId: string;
  reaction?: MomentReactionKind;
  timeAgoKey: Key;
};

export const momentSeenBy: SampleMomentViewer[] = [
  { personId: "rashad", reaction: "heart", timeAgoKey: "mom.sample.time.15m" },
  { personId: "ali", reaction: "thumbs", timeAgoKey: "mom.sample.time.1h" },
];

export const momentReplyKeys: Key[] = [
  "mom.reply.1",
  "mom.reply.2",
  "mom.reply.3",
  "mom.reply.4",
  "mom.reply.5",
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

/** Family Inbox & Notifications Center design preview items (all 11 types a–k). */
export type SampleInboxItem = InboxPreviewItem & {
  titleKey: Key;
  subtitleKey: Key;
  detailKey: Key;
  timeKey: Key;
  amountLabel?: string;
};

export const inboxItems: SampleInboxItem[] = [
  {
    id: "inb-sos",
    type: "sos_alert",
    category: "safety",
    personId: "leyla",
    day: "today",
    needsAction: true,
    initialUnread: true,
    pinned: true,
    titleKey: "inb.item.sos.title",
    subtitleKey: "inb.item.sos.sub",
    detailKey: "inb.item.sos.detail",
    timeKey: "inb.time.justNow",
  },
  {
    id: "inb-purchase",
    type: "purchase_request",
    category: "requests",
    personId: "ali",
    day: "today",
    needsAction: true,
    initialUnread: true,
    titleKey: "inb.item.purchase.title",
    subtitleKey: "inb.item.purchase.sub",
    detailKey: "inb.item.purchase.detail",
    timeKey: "inb.time.10m",
    amountLabel: "85 ₼",
  },
  {
    id: "inb-allowance",
    type: "allowance_paid",
    category: "money",
    personId: "ali",
    day: "today",
    needsAction: false,
    initialUnread: true,
    titleKey: "inb.item.allowance.title",
    subtitleKey: "inb.item.allowance.sub",
    detailKey: "inb.item.allowance.detail",
    timeKey: "inb.time.45m",
  },
  {
    id: "inb-invite",
    type: "event_invite",
    category: "calendar",
    personId: "rashad",
    day: "today",
    needsAction: true,
    initialUnread: true,
    titleKey: "inb.item.invite.title",
    subtitleKey: "inb.item.invite.sub",
    detailKey: "inb.item.invite.detail",
    timeKey: "inb.time.2h",
  },
  {
    id: "inb-conflict",
    type: "conflict_notice",
    category: "calendar",
    personId: "leyla",
    day: "today",
    needsAction: true,
    initialUnread: true,
    titleKey: "inb.item.conflict.title",
    subtitleKey: "inb.item.conflict.sub",
    detailKey: "inb.item.conflict.detail",
    timeKey: "inb.time.3h",
  },
  {
    id: "inb-task",
    type: "task_assigned",
    category: "tasks",
    personId: "ali",
    day: "yesterday",
    needsAction: true,
    initialUnread: true,
    titleKey: "inb.item.task.title",
    subtitleKey: "inb.item.task.sub",
    detailKey: "inb.item.task.detail",
    timeKey: "inb.time.yesterday",
  },
  {
    id: "inb-ping",
    type: "ping_received",
    category: "pings",
    personId: "rashad",
    day: "yesterday",
    needsAction: true,
    initialUnread: false,
    titleKey: "inb.item.ping.title",
    subtitleKey: "inb.item.ping.sub",
    detailKey: "inb.item.ping.detail",
    timeKey: "inb.time.yesterday",
  },
  {
    id: "inb-arrival",
    type: "arrival_alert",
    category: "safety",
    personId: "ali",
    day: "yesterday",
    needsAction: false,
    initialUnread: false,
    titleKey: "inb.item.arrival.title",
    subtitleKey: "inb.item.arrival.sub",
    detailKey: "inb.item.arrival.detail",
    timeKey: "inb.time.yesterday",
  },
  {
    id: "inb-grocery",
    type: "grocery_reminder",
    category: "tasks",
    personId: "leyla",
    day: "earlier",
    needsAction: false,
    initialUnread: false,
    titleKey: "inb.item.grocery.title",
    subtitleKey: "inb.item.grocery.sub",
    detailKey: "inb.item.grocery.detail",
    timeKey: "inb.time.2d",
  },
  {
    id: "inb-ayla",
    type: "ayla_suggestion",
    category: "ayla",
    personId: "ali",
    day: "earlier",
    needsAction: true,
    initialUnread: true,
    titleKey: "inb.item.ayla.title",
    subtitleKey: "inb.item.ayla.sub",
    detailKey: "inb.item.ayla.detail",
    timeKey: "inb.time.2d",
  },
  {
    id: "inb-summary",
    type: "weekly_summary",
    category: "ayla",
    personId: "leyla",
    day: "earlier",
    needsAction: false,
    initialUnread: false,
    dismissible: true,
    titleKey: "inb.item.summary.title",
    subtitleKey: "inb.item.summary.sub",
    detailKey: "inb.item.summary.detail",
    timeKey: "inb.time.3d",
  },
];

/** Family Messaging design preview samples (NO purple tones: mint, blue, peach only). */
export type ChatMember = {
  id: string;
  nameKey?: Key;
  fixedName?: string;
  initials: string;
  tone: "mint" | "blue" | "peach";
  role: ChatPreviewRole;
  elderFriendly?: boolean;
};

export const chatMembers: ChatMember[] = [
  { id: "leyla", fixedName: "Leyla", initials: "L", tone: "mint", role: "adult" },
  { id: "rashad", fixedName: "Rashad", initials: "R", tone: "blue", role: "adult" },
  { id: "ali", fixedName: "Əli", initials: "Ə", tone: "peach", role: "child" },
  {
    id: "grandma",
    nameKey: "chat.member.grandma",
    initials: "G",
    tone: "blue",
    role: "adult",
    elderFriendly: true,
  },
];

export const chatMemberById = (id: string) => chatMembers.find((m) => m.id === id);

export type SampleChatThread = ChatThreadMeta & {
  titleKey?: Key;
  fixedTitle?: string;
  lastPreviewKey?: Key;
  lastTimeKey?: Key;
  memberRoles?: Record<string, "owner" | "adult" | "teen" | "child">;
};

export const chatThreads: SampleChatThread[] = [
  {
    id: "chat-family",
    isGroup: true,
    titleKey: "chat.thread.ourFamily",
    memberIds: ["leyla", "rashad", "ali", "grandma"],
    initialPinned: true,
    initialMuted: false,
    initialUnreadCount: 2,
    lastPreviewKind: "event",
    lastPreviewKey: "chat.preview.family",
    lastTime: "14:22",
    memberRoles: {
      leyla: "owner",
      rashad: "adult",
      ali: "child",
      grandma: "adult",
    },
  },
  {
    id: "chat-parents",
    isGroup: true,
    titleKey: "chat.thread.parents",
    memberIds: ["leyla", "rashad"],
    initialPinned: true,
    initialMuted: false,
    initialUnreadCount: 1,
    lastPreviewKind: "text",
    lastPreviewKey: "chat.preview.parents",
    lastTime: "12:15",
    memberRoles: {
      leyla: "owner",
      rashad: "adult",
    },
  },
  {
    id: "chat-ali",
    isGroup: false,
    fixedTitle: "Əli",
    memberIds: ["leyla", "ali"],
    initialPinned: false,
    initialMuted: false,
    initialUnreadCount: 1,
    lastPreviewKind: "voice",
    lastPreviewKey: "chat.preview.ali",
    lastTime: "11:40",
  },
  {
    id: "chat-leyla",
    isGroup: false,
    fixedTitle: "Leyla",
    memberIds: ["rashad", "leyla"],
    initialPinned: false,
    initialMuted: true,
    initialUnreadCount: 0,
    lastPreviewKind: "photo",
    lastPreviewKey: "chat.preview.leyla",
    lastTime: "Yesterday",
    lastTimeKey: "chat.day.yesterday",
  },
  {
    id: "chat-grandma",
    isGroup: false,
    elderFriendly: true,
    titleKey: "chat.member.grandma",
    memberIds: ["leyla", "grandma"],
    initialPinned: false,
    initialMuted: false,
    initialUnreadCount: 0,
    lastPreviewKind: "text",
    lastPreviewKey: "chat.preview.grandma",
    lastTime: "Yesterday",
    lastTimeKey: "chat.day.yesterday",
  },
];

export type SampleChatMessage = Omit<
  ChatMessageItem,
  | "text"
  | "fileName"
  | "fileMeta"
  | "locationTitle"
  | "locationSub"
  | "eventTitle"
  | "eventTime"
  | "photoTitle"
> & {
  textKey?: Key;
  rawText?: string;
  translationsByLang?: Record<"az" | "en" | "ru" | "tr", string>;
  fileNameKey?: Key;
  fileMetaKey?: Key;
  locationTitleKey?: Key;
  locationSubKey?: Key;
  eventTitleKey?: Key;
  eventTimeKey?: Key;
  photoTitleKey?: Key;
  photoPalette?: "meadow" | "sunrise" | "breeze";
};

export const chatMessagesByThread: Record<string, SampleChatMessage[]> = {
  "chat-family": [
    {
      id: "m-fam-sys",
      chatId: "chat-family",
      senderId: "system",
      kind: "system",
      day: "earlier",
      time: "09:10",
      textKey: "chat.sample.sysJoined",
      reactions: [],
    },
    {
      id: "m-fam-text",
      chatId: "chat-family",
      senderId: "rashad",
      kind: "text",
      day: "yesterday",
      time: "18:05",
      textKey: "chat.sample.plain",
      reactions: [{ kind: "thumbs", count: 2, reactedByMe: true }],
    },
    {
      id: "m-fam-mixed",
      chatId: "chat-family",
      senderId: "grandma",
      kind: "text",
      day: "yesterday",
      time: "18:40",
      rawText: "Sabah məktəbə gedəndə, пожалуйста don't forget the art folder!",
      translationsByLang: {
        az: "Sabah məktəbə gedəndə, zəhmət olmasa rəsm qovluğunu unutmayın!",
        en: "When going to school tomorrow, please don't forget the art folder!",
        ru: "Завтра, когда пойдёте в школу, пожалуйста, не забудьте папку для рисования!",
        tr: "Yarın okula giderken lütfen resim dosyasını unutmayın!",
      },
      reactions: [{ kind: "heart", count: 3, reactedByMe: false }],
    },
    {
      id: "m-fam-long",
      chatId: "chat-family",
      senderId: "leyla",
      kind: "long_text",
      day: "today",
      time: "09:15",
      textKey: "chat.sample.long",
      status: "seen",
      seenByNames: ["Rashad", "Əli", "Grandma"],
      reactions: [],
    },
    {
      id: "m-fam-reply",
      chatId: "chat-family",
      senderId: "ali",
      kind: "reply",
      replyToId: "m-fam-long",
      day: "today",
      time: "09:24",
      textKey: "chat.sample.reply",
      reactions: [{ kind: "laugh", count: 1, reactedByMe: false }],
    },
    {
      id: "m-fam-photo",
      chatId: "chat-family",
      senderId: "leyla",
      kind: "photo",
      day: "today",
      time: "10:12",
      textKey: "chat.sample.photoCaption",
      photoTitleKey: "chat.sample.photoTitle",
      photoPalette: "meadow",
      status: "seen",
      seenByNames: ["Rashad", "Əli"],
      reactions: [{ kind: "wow", count: 2, reactedByMe: false }],
    },
    {
      id: "m-fam-voice",
      chatId: "chat-family",
      senderId: "ali",
      kind: "voice",
      day: "today",
      time: "11:30",
      textKey: "chat.type.voice",
      voiceDurationSec: 18,
      voiceHeights: [28, 54, 82, 46, 92, 64, 38, 76, 88, 50, 68, 42, 84, 58, 34, 62, 48, 30],
      reactions: [],
    },
    {
      id: "m-fam-file",
      chatId: "chat-family",
      senderId: "rashad",
      kind: "file",
      day: "today",
      time: "12:08",
      textKey: "chat.sample.fileCaption",
      fileNameKey: "chat.sample.fileName",
      fileMetaKey: "chat.sample.fileMeta",
      reactions: [],
    },
    {
      id: "m-fam-loc",
      chatId: "chat-family",
      senderId: "leyla",
      kind: "location",
      day: "today",
      time: "13:45",
      textKey: "chat.sample.locationCaption",
      locationTitleKey: "chat.sample.locationTitle",
      locationSubKey: "chat.sample.locationSub",
      status: "delivered",
      seenByNames: ["Rashad"],
      reactions: [],
    },
    {
      id: "m-fam-event",
      chatId: "chat-family",
      senderId: "leyla",
      kind: "event",
      day: "today",
      time: "14:22",
      textKey: "chat.sample.eventCaption",
      eventTitleKey: "chat.sample.eventTitle",
      eventTimeKey: "chat.sample.eventTime",
      rsvp: null,
      status: "sent",
      seenByNames: [],
      reactions: [{ kind: "heart", count: 1, reactedByMe: true }],
    },
  ],
  "chat-parents": [
    {
      id: "m-par-1",
      chatId: "chat-parents",
      senderId: "rashad",
      kind: "text",
      day: "today",
      time: "11:50",
      textKey: "chat.sample.parents1",
      reactions: [],
    },
    {
      id: "m-par-2",
      chatId: "chat-parents",
      senderId: "leyla",
      kind: "text",
      day: "today",
      time: "12:15",
      textKey: "chat.sample.parents2",
      status: "seen",
      seenByNames: ["Rashad"],
      reactions: [{ kind: "thumbs", count: 1, reactedByMe: true }],
    },
  ],
  "chat-ali": [
    {
      id: "m-ali-1",
      chatId: "chat-ali",
      senderId: "ali",
      kind: "voice",
      day: "today",
      time: "11:40",
      textKey: "chat.type.voice",
      voiceDurationSec: 12,
      voiceHeights: [32, 60, 74, 48, 86, 52, 70, 40, 78, 56, 44, 64, 36, 50],
      reactions: [],
    },
  ],
  "chat-leyla": [
    {
      id: "m-ley-1",
      chatId: "chat-leyla",
      senderId: "leyla",
      kind: "photo",
      day: "yesterday",
      time: "17:10",
      textKey: "chat.sample.photoCaption",
      photoTitleKey: "chat.sample.photoTitle",
      photoPalette: "sunrise",
      status: "seen",
      reactions: [],
    },
  ],
  "chat-grandma": [
    {
      id: "m-gma-1",
      chatId: "chat-grandma",
      senderId: "grandma",
      kind: "text",
      day: "yesterday",
      time: "16:20",
      textKey: "chat.sample.grandma1",
      reactions: [{ kind: "heart", count: 1, reactedByMe: true }],
    },
  ],
};

export const chatSharedMediaTabs = {
  media: [
    {
      id: "sm-1",
      titleKey: "chat.sample.photoTitle" as Key,
      metaKey: "chat.sample.mediaDate1" as Key,
    },
    {
      id: "sm-2",
      titleKey: "chat.sample.mediaTitle2" as Key,
      metaKey: "chat.sample.mediaDate2" as Key,
    },
  ],
  files: [
    { id: "sf-1", titleKey: "chat.sample.fileName" as Key, metaKey: "chat.sample.fileMeta" as Key },
  ],
  links: [
    {
      id: "sl-1",
      titleKey: "chat.sample.linkTitle" as Key,
      metaKey: "chat.sample.linkDomain" as Key,
    },
  ],
};
