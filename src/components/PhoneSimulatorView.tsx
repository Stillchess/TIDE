import {
  AuditLogCategory,
  AuditTagType,
  AuthScopes,
  TideConfig,
} from '../engine/types';
import { AdbDeviceInfo } from '../engine/realDeviceBridge';
import { DetectedNoteCard } from '../engine/realDeviceWorkflow';
import { RealDeviceAdbPanel } from './RealDeviceAdbPanel';

interface PhoneSimulatorViewProps {
  config: TideConfig;
  authScopes: AuthScopes;
  todayWatchedMin: number;
  emergencyStopNonce: number;
  onChangeConfig: (patch: Partial<TideConfig>) => void;
  onPushAuditLog: (tag: AuditTagType, category: AuditLogCategory, message: string) => void;
  onRecordRealEvent: (event: {
    kind: 'video' | 'image_note' | 'swipe' | 'photo_flip' | 'recovery';
    dwellSec?: number;
    photosFlipped?: number;
    noteTitle?: string;
    matchedKeyword?: string | null;
  }) => void;
  onSyncRealDevices: (
    devices: AdbDeviceInfo[],
    selected: AdbDeviceInfo | null,
    bridgeVersion: string
  ) => void;
  onUpdateScreenSnapshot: (blobUrl: string | null) => void;
  onUpdateRunnerState: (
    active: boolean,
    phase: string,
    dwellSec: number,
    activeNoteTitle?: string
  ) => void;
  onSyncDetectedCards: (cards: DetectedNoteCard[]) => void;
  onRaiseRealAlert: (title: string, description: string, severity: 'high' | 'medium') => void;
}

export function PhoneSimulatorView({
  config,
  authScopes,
  todayWatchedMin,
  emergencyStopNonce,
  onChangeConfig,
  onPushAuditLog,
  onRecordRealEvent,
  onSyncRealDevices,
  onUpdateScreenSnapshot,
  onUpdateRunnerState,
  onSyncDetectedCards,
  onRaiseRealAlert,
}: PhoneSimulatorViewProps) {
  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl font-bold tracking-[0.03em] text-[#17232E]">
            真机实控台 · 连接真实小红书 App
          </h1>
          <p className="mt-1 text-xs text-[#8B99A2]">
            通过本机 USB 调试（ADB 桥接 v1.4）直接操控你已登录真实账号的安卓手机，支持防滑入作者主页重定向、深度读评论与用户临时接管
          </p>
        </div>
      </div>

      <RealDeviceAdbPanel
        config={config}
        authScopes={authScopes}
        todayWatchedMin={todayWatchedMin}
        emergencyStopNonce={emergencyStopNonce}
        onChangeConfig={onChangeConfig}
        onPushAuditLog={onPushAuditLog}
        onRecordRealEvent={onRecordRealEvent}
        onSyncRealDevices={onSyncRealDevices}
        onUpdateScreenSnapshot={onUpdateScreenSnapshot}
        onUpdateRunnerState={onUpdateRunnerState}
        onSyncDetectedCards={onSyncDetectedCards}
        onRaiseRealAlert={onRaiseRealAlert}
      />
    </div>
  );
}
