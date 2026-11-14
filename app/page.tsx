import { loadDataset } from '@/lib/data';
import Dashboard from '@/components/dashboard';
import { loadHotspotIndex } from '@/lib/hotspot-archive';
import { readView } from '@/lib/view';

export const dynamic = 'force-dynamic';

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  try {
    const [data, index, query] = await Promise.all([loadDataset(), loadHotspotIndex(), searchParams]);
    const archive = Object.fromEntries(Object.entries(index).map(([region, months]) => [region, Object.keys(months)]));
    const initial = readView(query, data.regions, data.archiveStart, data.archiveEnd, archive);
    return <Dashboard regions={data.regions} start={data.archiveStart} end={data.archiveEnd} source={data.source} archive={archive} initial={initial} />;
  } catch (error) {
    console.error(error);
    return <main className="setup"><h1>FireChronicle</h1><p>The regional dataset is unavailable.</p>
      <p>Run <code>python pipeline/build.py</code>, then reload this page.</p></main>;
  }
}
