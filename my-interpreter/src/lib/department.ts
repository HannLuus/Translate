/** Derive department and bulk-pick group from a job title. Pure, no I/O. */

export type DepartmentName =
  | 'Finance'
  | 'Marketing'
  | 'Human Resources'
  | 'Logistics & Warehouse'
  | 'Sales'
  | 'Service'
  | 'Spare parts'
  | 'Administration'
  | 'Operations'
  | 'Management'
  | 'Branches'
  | 'Training'
  | 'Other';

type Rule = {
  department: DepartmentName;
  group: string;
  keywords: string[];
};

/** First matching rule wins. More specific titles (Branch Manager) sit above broader ones. */
const RULES: Rule[] = [
  {
    department: 'Branches',
    group: 'Branch Managers',
    keywords: ['branch manager', 'branch-manager', 'ဌာနခွဲမန်နေဂျာ', 'ဌာနခွဲ မန်နေဂျာ'],
  },
  {
    department: 'Spare parts',
    group: 'Spare parts',
    keywords: ['spare parts', 'spare-parts', 'spare part', 'အပိုပစ္စည်း'],
  },
  {
    department: 'Finance',
    group: 'Finance',
    keywords: ['cfo', 'finance', 'financial', 'accountant', 'accounting', 'ဘဏ္ဍာရေး', 'စာရင်းကိုင်'],
  },
  {
    department: 'Marketing',
    group: 'Marketing',
    keywords: ['marketing', 'စျေးကွက်', 'ဈေးကွက်'],
  },
  {
    department: 'Human Resources',
    group: 'Human Resources',
    keywords: ['human resources', 'human resource', 'hr', 'လူ့စွမ်းအား', 'လူ့စွမ်းအားအရင်းအမြစ်'],
  },
  {
    department: 'Logistics & Warehouse',
    group: 'Logistics & Warehouse',
    keywords: ['logistics', 'warehouse', 'ဂိုဒေါင်', 'ထောက်ပံ့ပို့ဆောင်'],
  },
  {
    department: 'Sales',
    group: 'Sales',
    keywords: ['sales', 'အရောင်း'],
  },
  {
    department: 'Service',
    group: 'Service',
    keywords: ['service', 'workshop', 'ဝန်ဆောင်မှု', 'အလုပ်ရုံ'],
  },
  {
    department: 'Administration',
    group: 'Administration',
    keywords: ['administration', 'admin', 'ရုံးအုပ်', 'စီမံရေး'],
  },
  {
    department: 'Operations',
    group: 'Operations',
    keywords: ['operations', 'operation', 'ops', 'လုပ်ငန်းလည်ပတ်'],
  },
  {
    department: 'Training',
    group: 'Training',
    keywords: ['training', 'trainer', 'သင်တန်း'],
  },
  {
    department: 'Management',
    group: 'Management',
    keywords: [
      'general manager',
      'managing director',
      'director',
      'ceo',
      'md',
      'အထွေထွေမန်နေဂျာ',
      'ညွှန်ကြားရေးမှူး',
    ],
  },
];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasKeyword(position: string, keyword: string): boolean {
  const hay = position.trim();
  if (!hay) return false;
  if (/[\u1000-\u109F]/.test(keyword)) {
    return hay.includes(keyword);
  }
  const needle = keyword.toLowerCase();
  const lower = hay.toLowerCase();
  if (needle.length <= 3 || needle.includes(' ')) {
    const re = new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(needle)}(?:$|[^a-z0-9])`, 'i');
    return re.test(lower);
  }
  return lower.includes(needle);
}

function matchRule(position: string): Rule | null {
  const text = position.trim();
  if (!text) return null;
  for (const rule of RULES) {
    if (rule.keywords.some((kw) => hasKeyword(text, kw))) return rule;
  }
  return null;
}

export function deriveDepartment(position: string): DepartmentName {
  return matchRule(position)?.department ?? 'Other';
}

export function deriveGroup(position: string): string {
  const rule = matchRule(position);
  if (rule) return rule.group;
  const trimmed = position.trim();
  return trimmed || 'Other';
}

export function groupPickLabel(group: string, count: number): string {
  if (group === 'Branch Managers') return `All Branch Managers (${count})`;
  return `${group} (${count})`;
}
