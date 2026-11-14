import { loadDataset } from '@/lib/data';
import Dashboard from '@/components/dashboard';
import { loadHotspotIndex } from '@/lib/hotspot-archive';

export const dynamic = 'force-dynamic';

export default async function Page() {
  try {
    const [data, index] = await Promise.all([loadDataset(), loadHotspotIndex()]);
    const archive = Object.fromEntries(Object.entries(index).map(([region, months]) => [region, Object.keys(months)]));
    return <Dashboard regions={data.regions} start={data.archiveStart} end={data.archiveEnd} source={data.source} archive={archive} />;
  } catch (error) {
    console.error(error);
    return <main className="setup"><h1>FireChronicle</h1><p>The regional dataset is unavailable.</p>
      <p>Run <code>python pipeline/build.py</code>, then reload this page.</p></main>;
  }
}
