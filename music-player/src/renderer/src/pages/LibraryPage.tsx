import { useLibraryStore } from '../store/libraryStore';
import ScanImportBar from '../components/library/ScanImportBar';
import SongList from '../components/library/SongList';

/** 歌曲库：扫描/导入 + 虚拟列表 */
export default function LibraryPage(): JSX.Element {
  const songs = useLibraryStore((state) => state.songs);
  const scanProgress = useLibraryStore((state) => state.scanProgress);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ScanImportBar />
      <div className="min-h-0 flex-1">
        <SongList songs={songs} scanProgress={scanProgress} />
      </div>
    </div>
  );
}
