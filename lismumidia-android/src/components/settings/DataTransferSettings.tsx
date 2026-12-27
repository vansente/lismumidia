import { useState } from 'react';
import { Box, Button, Typography } from '@mui/material';
import FileDownloadIcon from '@mui/icons-material/FileDownload';
import FileUploadIcon from '@mui/icons-material/FileUpload';
import FavoriteBorderIcon from '@mui/icons-material/FavoriteBorder';
import { importExportService } from '../../api/capacitor/importExport';
import { usePlaylistStore } from '../../store/playlistStore';
import { showToast } from '../common/ToastHost';

/** 数据导入导出：JSON schema 保留 song 快照（含平台 id），设置页入口 */
export default function DataTransferSettings(): JSX.Element {
  const [busy, setBusy] = useState(false);

  const exportBackup = (): void => {
    setBusy(true);
    importExportService.writeBackupFile().then((fileName) => {
      showToast(`已导出到 Documents/${fileName}`, 'success');
    }).catch((error: unknown) => {
      showToast(error instanceof Error ? error.message : '导出失败');
    }).finally(() => setBusy(false));
  };

  const importBackup = (): void => {
    setBusy(true);
    importExportService.importFromFile().then(() => {
      showToast('导入成功，正在重新加载…', 'success');
      window.setTimeout(() => window.location.reload(), 500);
    }).catch((error: unknown) => {
      showToast(error instanceof Error ? error.message : '导入失败');
    }).finally(() => setBusy(false));
  };

  /** 安全合并 PC 收藏：只追加收藏，不动歌单/历史/队列/设置 */
  const importPcFavorites = (): void => {
    setBusy(true);
    importExportService.importPcFavoritesFromFile().then(async (result) => {
      await usePlaylistStore.getState().reload();
      showToast(
        `导入完成：新增 ${result.added} 首，跳过重复 ${result.skipped} 首，当前共 ${result.total} 首`,
        'success',
      );
    }).catch((error: unknown) => {
      showToast(error instanceof Error ? error.message : '导入 PC 收藏失败');
    }).finally(() => setBusy(false));
  };

  return (
    <Box className="flex flex-col gap-4">
      <Box className="rounded-lg border border-divider/20 p-3">
        <Typography variant="subtitle1" sx={{ mb: 1 }}>导出歌单与收藏</Typography>
        <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mb: 2 }}>
          导出为 JSON 文件保存到本机 Documents 目录，包含歌单、收藏、最近播放、队列与关键设置，
          并保留完整歌曲快照（含各平台 id），可重新导入还原网络歌曲。
        </Typography>
        <Button
          size="small"
          variant="outlined"
          startIcon={<FileDownloadIcon />}
          onClick={exportBackup}
          disabled={busy}
        >
          导出 JSON
        </Button>
      </Box>

      <Box className="rounded-lg border border-divider/20 p-3">
        <Typography variant="subtitle1" sx={{ mb: 1 }}>导入歌单与收藏</Typography>
        <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mb: 2 }}>
          选择此前导出的 JSON 备份文件。导入会覆盖当前歌单/收藏/历史/队列，应用将自动重新加载。
        </Typography>
        <Button
          size="small"
          variant="outlined"
          color="warning"
          startIcon={<FileUploadIcon />}
          onClick={importBackup}
          disabled={busy}
          sx={{ flexWrap: 'wrap', textAlign: 'center' }}
        >
          选择备份文件并导入
        </Button>
      </Box>

      <Box className="rounded-lg border border-divider/20 p-3">
        <Typography variant="subtitle1" sx={{ mb: 1 }}>从 PC 导入我喜欢</Typography>
        <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mb: 2 }}>
          选择 PC 播放器导出的收藏文件（app 为 lismumidia-pc-favorites）。
          安全合并：只追加收藏并按 id / 身份键 / BV 号去重，现有歌单、收藏、历史、队列与设置全部保留。
        </Typography>
        <Button
          size="small"
          variant="outlined"
          color="primary"
          startIcon={<FavoriteBorderIcon />}
          onClick={importPcFavorites}
          disabled={busy}
          sx={{ flexWrap: 'wrap', textAlign: 'center' }}
        >
          从 PC 导入我喜欢
        </Button>
      </Box>
    </Box>
  );
}
