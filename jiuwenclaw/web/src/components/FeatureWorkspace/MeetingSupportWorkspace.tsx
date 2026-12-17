import { useState } from 'react';
import { Monitor, Video } from 'lucide-react';
import { RemoteSupportWorkspace } from './RemoteSupportWorkspace';
import { VideoMeetingWorkspace } from './VideoMeetingWorkspace';
import './MeetingSupportWorkspace.css';

interface MeetingSupportWorkspaceProps {
  onExit: () => void;
}

export function MeetingSupportWorkspace({ onExit }: MeetingSupportWorkspaceProps) {
  const [tab, setTab] = useState<'meeting' | 'support'>('meeting');

  return (
    <section className="meeting-support">
      <header className="meeting-support__header">
        <div className="meeting-support__heading">
          <span className="meeting-support__heading-icon"><Video /></span>
          <div>
          <div className="feature-workspace__eyebrow">Live Collaboration</div>
          <h2 className="feature-workspace__title">Video Meeting</h2>
          <p>Host secure meetings, collaborate with your team, and connect with clients.</p>
          </div>
        </div>
        <nav className="meeting-support__tabs" aria-label="Meeting tools">
          <button type="button" className={tab === 'meeting' ? 'is-active' : ''} onClick={() => setTab('meeting')}><Video />Video Meeting</button>
          <button type="button" className={tab === 'support' ? 'is-active' : ''} onClick={() => setTab('support')}><Monitor />Remote Support</button>
        </nav>
      </header>
      <div className="meeting-support__body">
        {tab === 'meeting'
          ? <VideoMeetingWorkspace onExit={onExit} embedded />
          : <RemoteSupportWorkspace onExit={onExit} embedded />}
      </div>
    </section>
  );
}

