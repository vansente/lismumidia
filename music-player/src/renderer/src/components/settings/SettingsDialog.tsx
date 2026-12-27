import { useState } from 'react';
import { Box, Dialog, DialogTitle, IconButton, Tab, Tabs } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { useSettingsStore } from '../../store/settingsStore';
import GeneralSettings from './GeneralSettings';
import AppearanceSettings from './AppearanceSettings';
import EqualizerSettings from './EqualizerSettings';
import LyricSettings from './LyricSettings';
import SourceSettings from './SourceSettings';
import ShortcutSettings from './ShortcutSettings';

const TABS = ['常规', '外观', '音效', '桌面歌词', '音源管理', '快捷键'];

/** 设置对话框容器：常规 / 外观 / 音效 / 桌面歌词 / 音源管理 / 快捷键 */
export default function SettingsDialog(): JSX.Element {
  const open = useSettingsStore((state) => state.dialogOpen);
  const close = useSettingsStore((state) => state.closeDialog);
  const [tab, setTab] = useState(0);

  return (
    <Dialog open={open} onClose={close} maxWidth="sm" fullWidth>
      <DialogTitle className="flex items-center justify-between">
        设置
        <IconButton size="small" onClick={close} aria-label="关闭设置">
          <CloseIcon fontSize="small" />
        </IconButton>
      </DialogTitle>
      <Box sx={{ borderBottom: 1, borderColor: 'divider' }}>
        <Tabs value={tab} onChange={(_event, value: number) => setTab(value)} variant="fullWidth">
          {TABS.map((label) => <Tab key={label} label={label} />)}
        </Tabs>
      </Box>
      <Box sx={{ p: 3, minHeight: 360 }}>
        {tab === 0 ? <GeneralSettings /> : null}
        {tab === 1 ? <AppearanceSettings /> : null}
        {tab === 2 ? <EqualizerSettings /> : null}
        {tab === 3 ? <LyricSettings /> : null}
        {tab === 4 ? <SourceSettings /> : null}
        {tab === 5 ? <ShortcutSettings /> : null}
      </Box>
    </Dialog>
  );
}
