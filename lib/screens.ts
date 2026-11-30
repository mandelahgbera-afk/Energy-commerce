// Every back-office screen, who may open it, and one line on what it is for. The nav, the home
// tiles and the guide's "who sees what" all read this list, so they can't disagree.
export const screens = [
  { href: '/counter', label: 'Counter', about: 'Sell, take payment, close the till.', roles: ['owner', 'counter'] },
  { href: '/orders', label: 'Orders', about: 'Every order and where it is, deliveries, customers and follow-ups.', roles: ['owner', 'counter', 'dispatcher', 'accountant'] },
  { href: '/riders', label: 'Riders', about: 'Add riders, see who is out and where, their figures and what customers said.', roles: ['owner', 'dispatcher'] },
  { href: '/rider', label: 'My drops', about: 'Your day: your map, what to collect, directions and the customer’s code.', roles: ['owner', 'driver'] },
  { href: '/stock', label: 'Stock room', about: 'Receive deliveries, pack orders, count shelves.', roles: ['owner', 'storekeeper', 'dispatcher', 'counter', 'accountant'] },
  { href: '/requests', label: 'Requests', about: 'Quote requests from the public shop.', roles: ['owner', 'counter', 'accountant'] },
  { href: '/readings', label: 'Readings', about: 'A customer\u2019s equipment and how it is doing.', roles: ['owner', 'counter', 'dispatcher', 'accountant'] },
  { href: '/owner', label: "Owner's day", about: 'Approvals, money in and out, who owes.', roles: ['owner', 'accountant'] },
  { href: '/books', label: 'Books', about: 'The month, entries, the bank and closing.', roles: ['owner', 'accountant'] },
  { href: '/labels', label: 'Shelf labels', about: 'Print labels with the price and a barcode that scans.', roles: ['owner', 'storekeeper'] },
  { href: '/import', label: 'Price list', about: "Bring in the shop's price list from Excel.", roles: ['owner'] },
  { href: '/settings', label: 'Settings', about: 'Shop details, hold times, limits and the team.', roles: ['owner'] },
  { href: '/help', label: 'How to use', about: 'The guide: every screen, step by step, for your job.', roles: ['owner', 'counter', 'storekeeper', 'dispatcher', 'driver', 'accountant'] },
] as const;
