import { useState } from 'react';
import { Box, Button, LinearProgress, Typography } from '@mui/material';
import FolderOpenIcon from '@mui/icons-material/FolderOpen';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import { api } from '../../api';
import { useLibraryStore } from '../../store/libraryStore';
import { useSettingsStore } from '../../store/settingsStore';
import { showToast } from '../common/ToastHost';

/** 扫描本地 / 手动导入按钮 + 扫描进度条；窄屏两按钮独占一行、进度另起一行 */
export default function ScanImportBar(): JSX.Element {
  const [busy, setBusy] = useState(false);
  const scanProgress = useLibraryStore((state) => state.scanProgress);

  const scan = async (): Promise<void> => {
    const folders = useSettingsStore.getState().settings.musicFolders;
    if (folders.length === 0) {
      useSettingsStore.getState().openDialog();
      showToast('请先在设置中添加音乐文件夹', 'warning');
      return;
    }
    setBusy(true);
    try {
      const result = await api.library.scan(folders);
      useLibraryStore.getState().setScanProgress(null);
      await useLibraryStore.getState().reload();
      showToast(`扫描完成：新增 ${result.added} 首，更新 ${result.updated} 首，移除 ${result.removed} 首`, 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : '扫描失败');
    } finally {
      setBusy(false);
    }
  };

  const importFiles = async (paths: string[]): Promise<void> => {
    if (paths.length === 0) {
      return;
    }
    setBusy(true);
    try {
      const songs = await api.library.importFiles(paths);
      await useLibraryStore.getState().reload();
      showToast(`已导入 ${songs.length} 首歌曲`, 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : '导入失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="flex shrink-0 flex-col gap-1 border-b border-divider/20 px-3 py-2 sm:flex-row sm:items-center sm:gap-2 sm:px-4"
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        const paths = Array.from(event.dataTransfer.files)
          .map((file) => api.library.pathForFile(file))
          .filter(Boolean);
        void importFiles(paths);
      }}
    >
      <div className="flex w-full min-w-0 gap-2 sm:w-auto sm:shrink-0">
        <Button
          size="small"
          variant="contained"
          startIcon={<FolderOpenIcon />}
          disabled={busy}
          sx={{ flex: 1, minWidth: 0, whiteSpace: 'nowrap', sm: { flex: 'none' } }}
          onClick={() => void scan()}
        >
          扫描本地
        </Button>
        <Button
          size="small"
          variant="outlined"
          startIcon={<UploadFileIcon />}
          disabled={busy}
          sx={{ flex: 1, minWidth: 0, whiteSpace: 'nowrap', sm: { flex: 'none' } }}
          onClick={() => {
            void api.library.pickFiles().then((paths) => importFiles(paths)).catch((error: unknown) => {
              showToast(error instanceof Error ? error.message : '打开文件选择框失败');
            });
          }}
        >
          导入歌曲
        </Button>
      </div>
      <Box className="w-full min-w-0 sm:flex-1 sm:pl-2">
        {scanProgress ? (
          <>
            <Typography variant="caption" className="block truncate text-muted">
              正在扫描：{scanProgress.currentFile.split(/[\\/]/).pop()}（{scanProgress.scanned}/{scanProgress.total}）
            </Typography>
            <LinearProgress
              variant="determinate"
              value={scanProgress.total > 0 ? (scanProgress.scanned / scanProgress.total) * 100 : 0}
              sx={{ mt: 0.5, height: 4, borderRadius: 2 }}
            />
          </>
        ) : (
          /* 360px 下隐藏拖拽提示，腾出按钮与进度空间 */
          <Typography variant="caption" className="hidden truncate text-muted sm:block">
            也可将音频文件拖到此处导入
          </Typography>
        )}
      </Box>
    </div>
  );
}
