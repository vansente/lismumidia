; 无心播放器 - NSIS 安装/卸载自定义脚本
; 目标：卸载时先结束本播放器所有进程（含主窗口与迷你窗，二者共用同一 exe），
;       避免进程占用程序文件导致卸载残留或删除失败。

!macro customUnInstall
  ; /IM 按进程映像名结束，/F 强制，/T 连同子进程一起结束；
  ; 静默执行，忽略「进程不存在」的返回码，避免中断卸载流程。
  nsExec::ExecToLog 'taskkill /F /T /IM "无心播放器.exe"'
  Pop $0
  ; 兼容历史版本可能残留的旧进程名（升级用户）
  nsExec::ExecToLog 'taskkill /F /T /IM "音乐播放器.exe"'
  Pop $0
  ; 留一点时间让句柄释放，再继续删除文件
  Sleep 800
!macroend
