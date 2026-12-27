import { useState } from 'react';
import { Box, Button, IconButton, List, ListItemButton, ListItemText, Tooltip, Typography } from '@mui/material';
import DeleteIcon from '@mui/icons-material/Delete';
import ClearAllIcon from '@mui/icons-material/ClearAll';
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import { usePlayerStore } from '../../store/playerStore';
import EmptyState from '../common/EmptyState';
import { formatTime } from '../../utils/format';

/** 当前播放队列：双击播放、删除、清空、HTML5 拖拽排序 */
export default function QueuePanel(): JSX.Element {
  const queue = usePlayerStore((state) => state.queue);
  const currentIndex = usePlayerStore((state) => state.currentIndex);
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <Box className="flex shrink-0 items-center justify-between px-3 py-2">
        <Typography variant="subtitle2">播放队列（{queue.length}）</Typography>
        <Button
          size="small"
          startIcon={<ClearAllIcon />}
          disabled={queue.length === 0}
          onClick={() => usePlayerStore.getState().clearQueue()}
        >
          清空
        </Button>
      </Box>
      {queue.length === 0 ? (
        <EmptyState title="队列为空" description="双击歌曲开始播放，或右键加入队列" />
      ) : (
        <List className="min-h-0 flex-1 overflow-auto py-0">
          {queue.map((song, index) => (
            <ListItemButton
              key={`${song.id}-${index}`}
              divider
              draggable
              selected={index === currentIndex}
              onDragStart={() => setDragIndex(index)}
              onDragOver={(event) => event.preventDefault()}
              onDrop={() => {
                if (dragIndex !== null && dragIndex !== index) {
                  usePlayerStore.getState().moveQueueItem(dragIndex, index);
                }
                setDragIndex(null);
              }}
              onDragEnd={() => setDragIndex(null)}
              onDoubleClick={() => usePlayerStore.getState().playQueue(queue, index)}
            >
              <DragIndicatorIcon fontSize="small" sx={{ mr: 1, color: 'text.secondary' }} />
              <ListItemText
                primary={song.title}
                secondary={`${song.artist} · ${formatTime(song.duration)}`}
                primaryTypographyProps={{ noWrap: true, color: index === currentIndex ? 'primary' : 'inherit' }}
              />
              <Tooltip title="移出队列">
                <IconButton
                  size="small"
                  onClick={(event) => {
                    event.stopPropagation();
                    usePlayerStore.getState().removeFromQueue(index);
                  }}
                >
                  <DeleteIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            </ListItemButton>
          ))}
        </List>
      )}
    </div>
  );
}
