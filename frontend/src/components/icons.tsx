interface IconProps {
  className?: string;
}

function base(props: IconProps) {
  return {
    className: props.className,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
}

/** SkyDive parachute mark — the one recognizable brand glyph. */
export function DiveMark({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <path d="M2.5 9.5a9.5 6.5 0 0 1 19 0" />
      <path d="M21.5 9.5c-1.6 1.3-3.2 1.3-4.8 0-1.5 1.3-3.1 1.3-4.7 0-1.6 1.3-3.2 1.3-4.8 0-1.5-1.3-3.1-1.3-4.7 0z" />
      <path d="M5.2 10.4l5.3 5.8M18.8 10.4l-5.3 5.8M12 10.8v5.4" />
      <circle cx="12" cy="18.6" r="1.4" fill="currentColor" stroke="none" />
      <path d="M12 20.1l-1.3 2.3M12 20.1l1.5 2.1" />
    </svg>
  );
}

export function SendIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <path d="M4 12h13M13 6l5 6-5 6" />
    </svg>
  );
}

export function CameraIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <path d="M4 8h3l2-2.5h6L17 8h3v11H4z" />
      <circle cx="12" cy="13.2" r="3.2" />
    </svg>
  );
}

export function CheckIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

export function XIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

export function ShieldIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <path d="M12 3l7 2.6V11c0 4.8-3 8.2-7 10-4-1.8-7-5.2-7-10V5.6z" />
      <path d="M9.5 12l2 2 3.5-4" />
    </svg>
  );
}

export function TerminalIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <rect x="3" y="4.5" width="18" height="15" rx="2" />
      <path d="M7 9.5l3 2.5-3 2.5M12.5 15H17" />
    </svg>
  );
}

export function ActivityIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <path d="M3 12h4l2.5-6 4 12L16 12h5" />
    </svg>
  );
}

export function AlertIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <path d="M12 4L2.8 20h18.4z" />
      <path d="M12 10v4.2" />
      <circle cx="12" cy="17.2" r="0.7" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function SpinnerIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })} className={`${className ?? ""} animate-spin`}>
      <path d="M12 3a9 9 0 1 0 9 9" />
    </svg>
  );
}

export function SparkleIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <path d="M12 3l1.7 5.3L19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7z" />
      <path d="M18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z" />
    </svg>
  );
}

export function GearIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06A1.7 1.7 0 0 0 15 19.4a1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 9 19.4a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.51 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.4 9c.24.6.86 1 1.51 1H21a2 2 0 1 1 0 4h-.09c-.65 0-1.27.4-1.51 1z" />
    </svg>
  );
}

export function LinkIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <path d="M10 14a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" />
      <path d="M14 10a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" />
    </svg>
  );
}

export function MicIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
      <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
      <path d="M12 19v4M8 23h8" />
    </svg>
  );
}

export function FolderIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
    </svg>
  );
}

export function DownloadIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <path d="M7 10l5 5 5-5M12 15V3" />
    </svg>
  );
}

export function CopyIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <rect x="9" y="9" width="13" height="13" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  );
}

export function RefreshIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <path d="M23 4v6h-6M1 20v-6h6" />
      <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
    </svg>
  );
}

export function TrashIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
    </svg>
  );
}

export function HelpIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <circle cx="12" cy="12" r="10" />
      <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
      <path d="M12 17h.01" />
    </svg>
  );
}

export function ZapIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" />
    </svg>
  );
}

export function PlusIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function PowerIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <path d="M12 3a7 7 0 0 0-7 7v6a7 7 0 0 0 7 7v-6a7 7 0 0 0-7-7z" />
      <path d="M12 12h.01" />
    </svg>
  );
}

export function PowerOffIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <path d="M12 3a7 7 0 0 0-7 7v6a7 7 0 0 0 7 7v-6a7 7 0 0 0-7-7z" />
      <path d="M12 12h.01M3 12h18" />
    </svg>
  );
}

export function RestartIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <path d="M12 3a7 7 0 0 0-7 7v6a7 7 0 0 0 7 7v-6a7 7 0 0 0-7-7z" />
      <path d="M12 12h.01M3 12h18M19 8l-2 2 2 2" />
    </svg>
  );
}

export function MonitorIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <path d="M3 6h18v13a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6z" />
      <path d="M9 21V5h6v16" />
    </svg>
  );
}

export function KeyboardIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <path d="M19 4H5c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2z" />
      <path d="M6 6h2M10 6h2M14 6h2M18 6h2M6 10h2M10 10h2M14 10h2M18 10h2M6 14h2M10 14h2M14 14h2M18 14h2" />
    </svg>
  );
}

export function MouseIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <path d="M3 12c0-2.21 1.794-4 4-4h8c2.206 0 4 1.79 4 4s-1.794 4-4 4H7c-2.206 0-4-1.79-4-4z" />
      <circle cx="7" cy="12" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function PlayIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <path d="M8 5l11 9-11 9z" />
    </svg>
  );
}

export function StopIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <rect x="6" y="6" width="12" height="12" rx="2" />
    </svg>
  );
}

export function FileIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" />
      <polyline points="13 2 13 9 20 9" />
    </svg>
  );
}

export function VideoIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <polygon points="22 7 15 10 22 13 22 7" />
      <polyline points="15 15 12 13 15 11" />
      <polyline points="15 19 12 17 15 15" />
      <path d="M22 7H8a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2z" />
    </svg>
  );
}

export function PackageIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <path d="M13 9V3.5L18.5 9H13z" />
      <path d="M2 18h20a1 1 0 0 0 1-1v-6a1 1 0 0 0-1-1H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1z" />
      <path d="M12 3L2 21h20L12 3z" />
    </svg>
  );
}

export function VolumeIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 5" />
      <path d="M15.54 8.46a5 5 0 0 1 0 7.07M17.34 16.34a9 9 0 0 1 0 12.72M14.93 14.93a13 13 0 0 1 0 18.14" />
    </svg>
  );
}

export function VolumeMuteIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 5" />
      <line x1="23" y1="9" x2="17" y2="15" />
      <line x1="17" y1="9" x2="23" y2="15" />
    </svg>
  );
}

export function BrightnessIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <path d="M12 3a6 6 0 0 0 9 9 6 6 0 0 1-9-9" />
      <path d="M12 1H3M12 21H3M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h20M21 4.22l-1.42 1.42M21 19.78l-1.42-1.42" />
    </svg>
  );
}

export function BatteryIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <rect x="2" y="7" width="14" height="10" rx="2" ry="2" />
      <path d="M16 5V3M16 7V5M16 9V5" />
    </svg>
  );
}

export function DiskIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <path d="M22 12H2l5.45 6L2 22h20l-5.45-6L22 12z" />
      <path d="M2 12h20M12 2l-5.45 6L12 22h5.45L12 2z" />
    </svg>
  );
}

export function NetworkIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <path d="M5 12h14M12 5l7 7-7 7M5 12l7-7 7 7" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

export function WifiIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <path d="M5 12.55a11 11 0 0 1 14.08 0M10.49 18.24a13 13 0 0 1 9.02 0M6.32 21.88a15.4 15.4 0 0 1 7.34 0M4.31 15.29A10.4 10.4 0 0 1 12.59 3M12.59 3A10.4 10.4 0 0 1 20.82 15.29" />
      <line x1="12.59" y1="3" x2="12.59" y2="21" />
    </svg>
  );
}

export function NotificationIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
    </svg>
  );
}

export function UpdateIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="7 10 12 15 17 10" />
      <line x1="12" y1="15" x2="12" y2="3" />
    </svg>
  );
}

export function BluetoothIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <path d="M15.4 13a2.4 2.4 0 0 1-2.4 2.4v-4.8a2.4 2.4 0 0 1 2.4 2.4zM3.9 17.4a2.1 2.1 0 0 1 2.1-2.1h9.2a2.1 2.1 0 0 1 2.1 2.1v0a2.1 2.1 0 0 1-2.1 2.1H6a2.1 2.1 0 0 1-2.1-2.1z" />
      <circle cx="12" cy="8" r="7" />
    </svg>
  );
}

export function BluetoothOffIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <path d="M15.4 13a2.4 2.4 0 0 1-2.4 2.4v-4.8a2.4 2.4 0 0 1 2.4 2.4zM3.9 17.4a2.1 2.1 0 0 1 2.1-2.1h9.2a2.1 2.1 0 0 1 2.1 2.1v0a2.1 2.1 0 0 1-2.1 2.1H6a2.1 2.1 0 0 1-2.1-2.1z" />
      <circle cx="12" cy="8" r="7" />
      <line x1="1" y1="1" x2="23" y2="23" />
    </svg>
  );
}

export function SpeakerIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 5" />
      <path d="M15.54 8.46a5 5 0 0 1 0 7.07M17.34 16.34a9 9 0 0 1 0 12.72M14.93 14.93a13 13 0 0 1 0 18.14" />
    </svg>
  );
}

export function UserIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
      <circle cx="12" cy="7" r="4" />
    </svg>
  );
}

export function UserAddIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
      <circle cx="12" cy="7" r="4" />
      <line x1="16" y1="16" x2="16" y2="8" />
      <line x1="12" y1="20" x2="16" y2="20" />
    </svg>
  );
}

export function FirewallIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    </svg>
  );
}

export function ServiceIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <circle cx="12" cy="12" r="3" />
      <path d="M5 12h14M12 5l7 7-7 7" />
    </svg>
  );
}

export function PrinterIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <path d="M17 17v2a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-2M17 17h4M7 17h4M10 21v-5a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v5z" />
      <path d="M12 12h4" />
    </svg>
  );
}

export function LogIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <path d="M12 1V4" />
      <path d="M4 7H4" />
      <path d="M13 3V6" />
      <path d="M4 13H4" />
      <path d="M13 9V12" />
      <path d="M10 3L3 10" />
      <path d="M14 3l7 7" />
      <path d="M10 13L3 20" />
      <path d="M14 13l7 7" />
      <path d="M2 10h14" />
      <path d="M2 14h14" />
      <path d="M2 18h14" />
    </svg>
  );
}

export function PlugIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <path d="M6.3 14.7A2.4 2.4 0 0 1 4.5 13H4A2 2 0 0 1 2 11V5a2 2 0 0 1 2-2h2" />
      <path d="M17.7 14.7A2.4 2.4 0 0 0 19.5 13H20a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2h-2" />
      <path d="M9 13V9a2 2 0 0 1 6 0v4" />
      <path d="M9 17h6" />
    </svg>
  );
}

export function MusicIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <path d="M9 18V5l12-2v13" />
      <circle cx="6" cy="18" r="3" />
      <circle cx="18" cy="16" r="3" />
    </svg>
  );
}

export function SpotifyIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2z" fill="currentColor" />
      <path d="M9.5 16.7c-.7 1.2-2.1 1.3-2.8.3-1.1-1.6-.8-3.9.7-5.1l1.7-.8c1.1 1.3 1.4 3 .5 4.4l-1.1.8z" fill="currentColor" />
      <path d="M15.5 14.5c-.6 1.3-2.2 1.4-3 .3-1.1-1.7-.9-4.2.7-5.6l1.8-.8c1.1 1.4 1.3 3.1.5 4.5l-1.1.8z" fill="currentColor" />
      <path d="M17 12.5c-.5 1.4-2.2 1.6-3.1.4-1.1-1.7-.8-4.1.6-5.5l1.8-.8c1 1.3 1.2 3 .4 4.4l-1.1.8z" fill="currentColor" />
    </svg>
  );
}

export function YouTubeIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <rect x="2" y="2" width="20" height="20" rx="5" fill="currentColor" />
      <path d="M7 8l10 6-10 6z" fill="#fff" />
    </svg>
  );
}

export function MailIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <rect x="2" y="4" width="20" height="16" rx="2" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" stroke="currentColor" strokeWidth="2" fill="none" />
    </svg>
  );
}

export function CalendarIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <rect x="3" y="4" width="18" height="18" rx="2" ry="2" fill="none" stroke="currentColor" strokeWidth="2" />
      <line x1="16" y1="2" x2="16" y2="6" stroke="currentColor" strokeWidth="2" />
      <line x1="8" y1="2" x2="8" y2="6" stroke="currentColor" strokeWidth="2" />
      <line x1="3" y1="10" x2="21" y2="10" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

export function ContactsIcon({ className }: IconProps) {
  return (
    <svg {...base({ className })}>
      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" stroke="currentColor" strokeWidth="2" fill="none" />
      <circle cx="9" cy="7" r="4" stroke="currentColor" strokeWidth="2" fill="none" />
      <path d="M23 21v-2a4 4 0 0 0-3-3.87" stroke="currentColor" strokeWidth="2" fill="none" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" stroke="currentColor" strokeWidth="2" fill="none" />
    </svg>
  );
}
