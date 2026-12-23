import { Application } from '../types/application';

export const MOCK_APPLICATIONS: Application[] = [
  {
    id: 1,
    author_id: 101,
    title:
      'Алгоритм роевой навигации автономных мобильных роботов в условиях ограниченной связи',
    publication_date: '2026-12-25',
    status: 'pending',
  },
  {
    id: 2,
    author_id: 102,
    title: 'Микроэлементный состав почв влажно-субтропической зоны',
    publication_date: '2027-02-15',
    status: 'rejected',
  },
  {
    id: 3,
    author_id: 101,
    title:
      'Модульное моделирование адаптации скелетных мышц к физическим нагрузкам',
    publication_date: '2027-01-20',
    status: 'approved',
  },
];
