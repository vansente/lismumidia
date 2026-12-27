import { useEffect, useState } from 'react';
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  TextField,
} from '@mui/material';

export interface LyricInputDialogProps {
  open: boolean;
  /** 检索中禁用提交，防重复点击 */
  loading?: boolean;
  onClose: () => void;
  /** 歌名必填、歌手选填；仅在歌名非空时触发 */
  onSubmit: (title: string, artist: string) => void;
}

/**
 * 「按歌名搜歌词」轻量输入对话框（REQ-5）：歌名必填、歌手选填。
 * 不依赖当前播放歌曲，无当前曲时按钮仍可点击。loading 时禁用提交防重复。
 */
export default function LyricInputDialog({
  open,
  loading = false,
  onClose,
  onSubmit,
}: LyricInputDialogProps): JSX.Element {
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');

  // 每次打开清空上一轮输入，避免残留歌名误检索
  useEffect(() => {
    if (open) {
      setTitle('');
      setArtist('');
    }
  }, [open]);

  const submit = (): void => {
    const trimmed = title.trim();
    if (!trimmed || loading) {
      return;
    }
    onSubmit(trimmed, artist.trim());
  };

  return (
    <Dialog open={open} onClose={loading ? undefined : onClose} fullWidth maxWidth="xs">
      <DialogTitle>按歌名搜歌词</DialogTitle>
      <DialogContent dividers>
        <TextField
          autoFocus
          fullWidth
          margin="dense"
          size="small"
          label="歌名（必填）"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              submit();
            }
          }}
          inputProps={{ 'aria-label': '歌词歌名' }}
        />
        <TextField
          fullWidth
          margin="dense"
          size="small"
          label="歌手（选填）"
          value={artist}
          onChange={(event) => setArtist(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              submit();
            }
          }}
          inputProps={{ 'aria-label': '歌词歌手' }}
        />
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={loading}>取消</Button>
        <Button
          onClick={submit}
          variant="contained"
          disabled={loading || !title.trim()}
        >
          {loading ? '检索中…' : '搜索歌词'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
