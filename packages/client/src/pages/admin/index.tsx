import { Route, Routes } from 'react-router-dom';
import { Overview, Analytics } from './Overview';
import { Users } from './Users';
import { Servers } from './Servers';
import { Infrastructure } from './Infrastructure';
import { Activity } from './Activity';
import { WalletHistory } from './WalletHistory';
import { Referrals } from './Referrals';
import { Teams } from './Teams';
import { Billing } from './Billing';
import { Controls } from './Controls';
import { HalloweenAdmin } from './Halloween';
import NotFound from '@/app/not-found';
export default function AdminPage() {
  return (
    <Routes>
      <Route index element={<Overview />} />
      <Route path="analytics" element={<Analytics />} />
      <Route path="users" element={<Users />} />
      <Route path="servers" element={<Servers />} />
      <Route path="infrastructure" element={<Infrastructure />} />
      <Route path="wallet" element={<WalletHistory />} />
      <Route path="referrals" element={<Referrals />} />
      <Route path="teams" element={<Teams />} />
      <Route path="billing" element={<Billing />} />
      <Route path="controls" element={<Controls />} />
      <Route path="halloween" element={<HalloweenAdmin />} />
      <Route path="activity" element={<Activity />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
