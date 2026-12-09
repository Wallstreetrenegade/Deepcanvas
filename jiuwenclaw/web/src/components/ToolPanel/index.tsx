import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PersonalTasksPanel } from '../PersonalTasksPanel';
import './ToolPanel.css';

type ToolTabKey = 'tasks' | 'personal';

export function ToolPanel() {
  const { t } = useTranslation();
  const [activeTab, setActiveTab] = useState<ToolTabKey>('tasks');

  return (
    <div data-testid="tool-panel" className="toolpanel-shell bg-panel border-l border-border h-full overflow-hidden py-4 px-3 shrink-0">
      <div className="h-full bg-panel flex flex-col overflow-hidden">
        <div className="toolpanel-tabs">
          <button type="button" className={`toolpanel-tab ${activeTab === 'tasks' ? 'is-active' : ''}`} onClick={() => setActiveTab('tasks')}>
            {t('toolPanel.tabs.tasks')}
          </button>
          <button type="button" className={`toolpanel-tab ${activeTab === 'personal' ? 'is-active' : ''}`} onClick={() => setActiveTab('personal')}>
            My Tasks
          </button>
        </div>
        {activeTab === 'tasks' ? <PersonalTasksPanel scope="all" /> : <PersonalTasksPanel scope="mine" />}
      </div>
    </div>
  );
}
