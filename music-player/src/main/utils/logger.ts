import log from 'electron-log';

/** 主进程统一日志配置：落盘到 userData/logs/main.log，便于现场排查 */
log.transports.file.level = 'info';
log.transports.console.level = 'debug';
log.transports.file.maxSize = 5 * 1024 * 1024;
log.initialize?.();

export default log;
