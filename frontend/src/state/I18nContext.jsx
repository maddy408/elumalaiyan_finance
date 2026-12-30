import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api } from '../api/client';

const I18nContext = createContext(null);
const LS_KEY = 'ef.lang';

// English is the built-in fallback so the UI is never blank while the Tamil
// pack loads (or if a key is missing on the server).
const EN = {
  'app.title': 'Elumalaiyan Chit Fund',
  'nav.dashboard': 'Dashboard',
  'nav.collection': 'Collection',
  'nav.daily_collection': 'Daily',
  'nav.weekly_collection': 'Weekly',
  'nav.monthly_collection': 'Monthly',
  'nav.pending': 'Pending Dues',
  'nav.customers': 'Customers',
  'nav.chits': 'Chits',
  'nav.finance': 'Finance',
  'nav.reports': 'Reports',
  'nav.expenses': 'Expenses',
  'nav.income': 'Office Income',
  'nav.employees': 'Employees',
  'nav.audit': 'Audit Logs',
  'nav.settings': 'Settings',
  'nav.profile': 'Profile',
  'nav.logout': 'Logout',
  'action.view': 'View',
  'action.edit': 'Edit',
  'action.delete': 'Delete',
  'action.create': 'Create',
  'action.save': 'Save',
  'action.cancel': 'Cancel',
  'action.clear': 'Clear filters',
  'action.export': 'Export Excel',
  'action.collect': 'Collect',
  'field.search': 'Search',
  'field.installment_amount': 'Installment Amount',
  'field.principal_amount': 'Chit Amount',
  'field.paid_amount': 'Paid Amount',
  'field.balance': 'Balance',
  'field.status': 'Status',
  'dash.office_cash': 'Office Cash',
  'dash.bank_cash': 'Bank Cash',
  'dash.total_amount': 'Total Amount',
  'dash.today_collected': 'Collected Today',
  'dash.today_expected': 'Expected Today',
  'dash.today_pending': 'Pending Today',
  'dash.overdue': 'Overdue Amount',
  'dash.due_customers': 'Due Customers',
  'dash.employee_collection': 'Employee Collection',
  'col.daily_title': 'Daily Collection',
  'col.weekly_title': 'Weekly Collection',
  'col.monthly_title': 'Monthly Collection',
  'col.due_no': 'Due No',
  'col.due_prefix': 'Due',
  'col.bill_no': 'Bill No',
  'col.monthly_emi': 'Monthly EMI',
  'col.current_due': 'Current Monthly Due',
  'col.entries': 'Collection Entries',
  'col.total_collected': 'Total Collected',
  'col.office_expense': 'Office Expense',
  'col.groups': 'Chit Groups',
  'col.all_monthly': 'All Monthly Chits',
  'town.chinthamani': 'Chinthamani',
  'town.puliyangudi': 'Puliyangudi',
  'town.vasudevanallur': 'Vasudevanallur',
  'town.singilipatti': 'Singilipatti',
};

export const TOWNS = ['Chinthamani', 'Puliyangudi', 'Vasudevanallur', 'Singilipatti'];

export function I18nProvider({ children }) {
  const [lang, setLangState] = useState(() => {
    try { return localStorage.getItem(LS_KEY) || 'en'; } catch { return 'en'; }
  });
  const [messages, setMessages] = useState({});
  const [ready, setReady] = useState(false);

  const loadLang = useCallback(async (l) => {
    setReady(false);
    try {
      const res = await api.get('/api/meta/translations', { params: { lang: l } });
      setMessages(res.data?.messages || {});
    } catch {
      setMessages({});
    } finally {
      setReady(true);
    }
  }, []);

  useEffect(() => { loadLang(lang); }, [lang, loadLang]);

  const setLang = useCallback((l) => {
    try { localStorage.setItem(LS_KEY, l); } catch { /* ignore */ }
    setLangState(l);
  }, []);

  const t = useCallback(
    (key, fallback) => messages[key] ?? EN[key] ?? fallback ?? key,
    [messages]
  );

  const townLabel = useCallback(
    (name) => {
      if (!name) return '';
      const key = `town.${String(name).trim().toLowerCase()}`;
      return messages[key] ?? EN[key] ?? name;
    },
    [messages]
  );

  const value = useMemo(() => ({ lang, setLang, t, townLabel, ready }), [lang, setLang, t, townLabel, ready]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export const useI18n = () => useContext(I18nContext) || { lang: 'en', setLang: () => {}, t: (k, f) => f ?? k, townLabel: (n) => n || '', ready: true };
