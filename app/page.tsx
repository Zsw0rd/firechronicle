import { loadDataset } from '@/lib/data';
import Dashboard from '@/components/dashboard';

export const dynamic = 'force-dynamic';

export default async function Page() {
  try {
    const data = await loadDataset();
    return <Dashboard regions={data.regions} start={data.archiveStart} end={data.archiveEnd} source={data.source} />;
  } catch (error) {
    console.error(error);
    return <main className="setup"><h1>FireChronicle</h1><p>The regional dataset is unavailable.</p>
      <p>Run <code>python pipeline/build.py</code>, then reload this page.</p></main>;
  }
}
