import { Chip, Dialog, DialogContent, DialogTitle, List, ListItemButton, ListItemText } from '@mui/material';
import type { LyricCandidate } from '@shared/types/models';
import { isDurationClose } from '@shared/utils/lyricCandidates';
import { formatTime } from '../../utils/format';

export interface LyricCandidateDialogProps {
  open: boolean;
  candidates: LyricCandidate[];
  /** 当前音频时长（秒），用于「时长接近」徽标判定 */
  songDuration: number;
  onClose: () => void;
  onSelect: (candidate: LyricCandidate) => void;
}

const SOURCE_LABEL: Record<LyricCandidate['source'], string> = {
  netease: '网易云',
  lrclib: 'LRCLIB',
};

/** 候选歌词选择弹窗：每行展示歌名—歌手 + 专辑·时长·来源 + 可选「时长接近」徽标 */
export default function LyricCandidateDialog({
  open,
  candidates,
  songDuration,
  onClose,
  onSelect,
}: LyricCandidateDialogProps): JSX.Element {
  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>发现多份歌词，请选择匹配的一份</DialogTitle>
      <DialogContent dividers>
        <List disablePadding>
          {candidates.map((candidate) => {
            const durationClose = isDurationClose(songDuration, candidate.duration);
            const secondary = [
              candidate.album || '未知专辑',
              candidate.duration > 0 ? formatTime(candidate.duration) : '时长未知',
              SOURCE_LABEL[candidate.source],
            ].join(' · ');
            return (
              <ListItemButton
                key={candidate.id}
                onClick={() => onSelect(candidate)}
                data-testid="lyric-candidate-item"
                data-candidate-id={candidate.id}
              >
                <ListItemText
                  primary={`${candidate.title}${candidate.artist ? ` — ${candidate.artist}` : ''}`}
                  secondary={secondary}
                />
                {durationClose ? (
                  <Chip size="small" color="primary" variant="outlined" label="时长接近" />
                ) : null}
              </ListItemButton>
            );
          })}
        </List>
      </DialogContent>
    </Dialog>
  );
}
