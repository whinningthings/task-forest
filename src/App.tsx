import { useState, useEffect } from 'react';
import { invoke } from '@tauri-apps/api/core';

interface Subtask {
  id: string;
  title: string;
  is_completed: boolean;
}

interface Task {
  id: string;
  title: string;
  description: string | null;
  deadline: string | null;
  status: string;
  created_at: string;
  updated_at: string;
  category_id: number | null;
  category_name: string | null;
  tags: string[];
  recurrence: string | null;
  subtasks: Subtask[];
  completed_at: string | null;
  urgent: boolean;
}

interface Category {
  id: number;
  name: string;
  color: string | null;
}

interface Tag {
  id: number;
  name: string;
}

interface Note {
  id: string;
  content: string;
  timestamp: string;
}

interface FileLink {
  id: string;
  path: string;
  label: string | null;
}

interface TaskDetails {
  task: Task;
  subtasks: Subtask[];
  notes: Note[];
  links: FileLink[];
}

// ---------- date helpers ----------
const parseDue = (dl: string): Date => new Date(dl.length === 10 ? dl + 'T12:00:00' : dl);
const startOfDay = (d: Date) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const isSameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

const dueDiffDays = (dl: string): number => {
  const due = startOfDay(parseDue(dl));
  const today = startOfDay(new Date());
  return Math.round((due.getTime() - today.getTime()) / 86400000);
};

const fmtDue = (dl: string): string => {
  const diff = dueDiffDays(dl);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return '1d overdue';
  if (diff < 0) return `${-diff}d overdue`;
  if (diff < 7) return parseDue(dl).toLocaleDateString(undefined, { weekday: 'long' });
  return parseDue(dl).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};

const dueClass = (dl: string): string => {
  const diff = dueDiffDays(dl);
  if (diff < 0) return 'overdue';
  if (diff === 0) return 'today';
  if (diff <= 7) return 'soon';
  return 'later';
};

const GROUP_ORDER = ['overdue', 'today', 'week', 'nextweek', 'later', 'someday'] as const;
const GROUP_META: Record<string, { title: string; icon: string; cls: string }> = {
  overdue: { title: 'Overdue', icon: '🔥', cls: 'overdue' },
  today: { title: 'Due Today', icon: '🌅', cls: 'today' },
  week: { title: 'Due This Week', icon: '📅', cls: 'week' },
  nextweek: { title: 'Due Next Week', icon: '🗓️', cls: 'week' },
  later: { title: 'Later', icon: '🍂', cls: '' },
  someday: { title: 'Someday — no due date', icon: '🌊', cls: '' },
};

const sortTasks = (a: Task, b: Task): number => {
  if (a.urgent !== b.urgent) return a.urgent ? -1 : 1;
  if (!a.deadline && !b.deadline) return 0;
  if (!a.deadline) return 1;
  if (!b.deadline) return -1;
  return a.deadline.localeCompare(b.deadline);
};

function App() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [initialSubtasks, setInitialSubtasks] = useState('');
  const [initialNotes, setInitialNotes] = useState('');
  const [status, setStatus] = useState('To Do');
  const [selectedCategoryId, setSelectedCategoryId] = useState<number | null>(null);
  const [selectedTags, setSelectedTags] = useState<number[]>([]);
  const [deadline, setDeadline] = useState('');
  const [recurrence, setRecurrence] = useState<string | null>(null);
  const [urgent, setUrgent] = useState(false);
  const [newTagInput, setNewTagInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Task[] | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editDeadline, setEditDeadline] = useState('');
  const [loading, setLoading] = useState(true);

  const [activeCategory, setActiveCategory] = useState<number | null>(null);
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [showStats, setShowStats] = useState(false);

  const [showCatModal, setShowCatModal] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatColor, setNewCatColor] = useState('#e0b070');
  const [editingCatId, setEditingCatId] = useState<number | null>(null);

  const [showTagModal, setShowTagModal] = useState(false);
  const [newTagName, setNewTagName] = useState('');
  const [editingTagId, setEditingTagId] = useState<number | null>(null);

  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [details, setDetails] = useState<TaskDetails | null>(null);
  const [subtaskTitle, setSubtaskTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [filePath, setFilePath] = useState('');
  const [fileLabel, setFileLabel] = useState('');

  const fetchTasks = async () => {
    try {
      const result: Task[] = await invoke('get_tasks');
      setTasks(prev => JSON.stringify(prev) === JSON.stringify(result) ? prev : result);
    } catch (error) {
      console.error('Error fetching tasks:', error);
    } finally {
      setLoading(false);
    }
  };

  const fetchCategories = async () => {
    try {
      const result: Category[] = await invoke('get_categories');
      setCategories(result);
    } catch (error) {
      console.error('Error fetching categories:', error);
    }
  };

  const fetchTags = async () => {
    try {
      const result: Tag[] = await invoke('get_tags');
      setTags(result);
    } catch (error) {
      console.error('Error fetching tags:', error);
    }
  };

  useEffect(() => {
    fetchTasks();
    fetchCategories();
    fetchTags();
  }, []);

  // Auto-refresh safety net: the list stays current even if a refresh is
  // ever missed, and tasks added via Signal or the widget appear on their own.
  useEffect(() => {
    const timer = setInterval(() => { fetchTasks(); }, 4000);
    return () => clearInterval(timer);
  }, []);

  // Debounced search across tasks, roots, notes and tags
  useEffect(() => {
    if (!searchQuery.trim()) { setSearchResults(null); return; }
    const timer = setTimeout(async () => {
      try {
        const res: Task[] = await invoke('search_tasks', { query: searchQuery.trim() });
        setSearchResults(res);
      } catch (error) {
        console.error('Search failed:', error);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Escape closes the topmost layer (stats, modals, then detail panel)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (showStats) { setShowStats(false); return; }
      if (showCatModal) { setShowCatModal(false); return; }
      if (showTagModal) { setShowTagModal(false); return; }
      if (selectedTaskId) { setSelectedTaskId(null); setDetails(null); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showStats, showCatModal, showTagModal, selectedTaskId]);

  // Sync editable fields when a (different) task is opened
  useEffect(() => {
    if (details) {
      setEditTitle(details.task.title);
      setEditDesc(details.task.description || '');
      setEditDeadline(details.task.deadline ? details.task.deadline.slice(0, 10) : '');
    }
  }, [selectedTaskId, details?.task.id]);

  const addTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setShowForm(false);
    const problems: string[] = [];
    try {
      const id = await invoke('create_task', {
        title,
        description: description || null,
        deadline: deadline || null,
        status,
        categoryId: selectedCategoryId,
        recurrence,
        urgent
      }) as string;

      // The task exists — show it immediately, no matter what happens next
      await fetchTasks();

      for (const tagId of selectedTags) {
        try {
          await invoke('assign_tag_to_task', { taskId: id, tagId });
        } catch (err) {
          problems.push(`tag: ${err}`);
        }
      }

      if (initialSubtasks.trim()) {
        const lines = initialSubtasks.split('\n').filter(l => l.trim());
        for (const line of lines) {
          try {
            await invoke('add_subtask', { taskId: id, title: line.trim() });
          } catch (err) {
            problems.push(`subtask "${line.trim()}": ${err}`);
          }
        }
      }

      if (initialNotes.trim()) {
        try {
          await invoke('add_note', { taskId: id, content: initialNotes.trim() });
        } catch (err) {
          problems.push(`note: ${err}`);
        }
      }

      if (problems.length > 0) {
        // The task itself is safe — tell us exactly which extra step failed
        alert(`The task was planted, but some details didn't take root:\n${problems.join('\n')}`);
      }

      setTitle('');
      setDescription('');
      setInitialSubtasks('');
      setInitialNotes('');
      setSelectedCategoryId(null);
      setSelectedTags([]);
      setDeadline('');
      setRecurrence(null);
      setUrgent(false);
      await fetchTasks();
    } catch (error) {
      console.error('Task Forest: Planting failed:', error);
      alert(`Forest Error: ${error}`);
    }
  };

  const selectTag = (t: Tag) => {
    setSelectedTags(prev => prev.includes(t.id) ? prev : [...prev, t.id]);
    setNewTagInput('');
  };

  const quickAddTag = async () => {
    const name = newTagInput.trim();
    if (!name) return;
    try {
      const existing = tags.find(t => t.name.toLowerCase() === name.toLowerCase());
      if (existing) {
        selectTag(existing);
        return;
      }
      const id = await invoke('create_tag', { name }) as number;
      await fetchTags();
      setSelectedTags(prev => [...prev, id]);
      setNewTagInput('');
    } catch (error) {
      console.error('Error adding tag:', error);
      alert(`Forest Error: ${error}`);
    }
  };

  const tagSuggestions = newTagInput.trim()
    ? tags.filter(t => t.name.toLowerCase().includes(newTagInput.trim().toLowerCase()) && !selectedTags.includes(t.id)).slice(0, 5)
    : [];

  const createCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    try {
      if (editingCatId) {
        await invoke('update_category', { id: editingCatId, name: newCatName, color: newCatColor });
        setEditingCatId(null);
      } else {
        await invoke('create_category', { name: newCatName, color: newCatColor });
      }
      setNewCatName('');
      setNewCatColor('#e0b070');
      setShowCatModal(false);
      await fetchCategories();
    } catch (error) {
      console.error('Error processing category:', error);
      alert(`Forest Error: ${error}`);
    }
  };

  const deleteCategory = async (id: number) => {
    try {
      await invoke('delete_category', { id });
      if (activeCategory === id) setActiveCategory(null);
      await fetchCategories();
    } catch (error) {
      console.error('Error deleting category:', error);
      alert(`Forest Error: ${error}`);
    }
  };

  const createTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTagName.trim()) return;
    try {
      if (editingTagId) {
        await invoke('update_tag', { id: editingTagId, name: newTagName });
        setEditingTagId(null);
      } else {
        await invoke('create_tag', { name: newTagName });
      }
      setNewTagName('');
      setShowTagModal(false);
      await fetchTags();
    } catch (error) {
      console.error('Error processing tag:', error);
      alert(`Forest Error: ${error}`);
    }
  };

  const deleteTag = async (id: number) => {
    try {
      await invoke('delete_tag', { id });
      if (activeTag === tags.find(t => t.id === id)?.name) setActiveTag(null);
      await fetchTags();
    } catch (error) {
      console.error('Error deleting tag:', error);
      alert(`Forest Error: ${error}`);
    }
  };

  const selectTask = async (id: string) => {
    setSelectedTaskId(id);
    try {
      const result: TaskDetails = await invoke('get_task_details', { id });
      setDetails(result);
    } catch (error) {
      console.error('Error fetching details:', error);
    }
  };

  const addSubtask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subtaskTitle.trim() || !selectedTaskId) return;
    try {
      await invoke('add_subtask', { taskId: selectedTaskId, title: subtaskTitle });
      setSubtaskTitle('');
      await refreshDetails();
      await fetchTasks();
    } catch (error) {
      console.error('Error adding subtask:', error);
      alert(`Forest Error: ${error}`);
    }
  };

  const toggleSubtask = async (id: string) => {
    try {
      await invoke('toggle_subtask', { subtaskId: id });
      await refreshDetails();
      await fetchTasks();
    } catch (error) {
      console.error('Error toggling subtask:', error);
      alert(`Forest Error: ${error}`);
    }
  };

  const addNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteContent.trim() || !selectedTaskId) return;
    try {
      await invoke('add_note', { taskId: selectedTaskId, content: noteContent });
      setNoteContent('');
      await refreshDetails();
    } catch (error) {
      console.error('Error adding note:', error);
      alert(`Forest Error: ${error}`);
    }
  };

  const addFileLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!filePath.trim() || !selectedTaskId) return;
    try {
      await invoke('add_file_link', { taskId: selectedTaskId, path: filePath, label: fileLabel || undefined });
      setFilePath('');
      setFileLabel('');
      await refreshDetails();
    } catch (error) {
      console.error('Error adding file link:', error);
      alert(`Forest Error: ${error}`);
    }
  };

  const updateStatus = async (newStatus: string) => {
    if (!selectedTaskId) return;
    try {
      await invoke('update_task_status', { id: selectedTaskId, status: newStatus });
      await refreshDetails();
      await fetchTasks();
    } catch (error) {
      console.error('Error updating status:', error);
      alert(`Forest Error: ${error}`);
    }
  };

  const toggleTaskDone = async (task: Task) => {
    try {
      const next = task.status === 'Done' ? 'To Do' : 'Done';
      await invoke('update_task_status', { id: task.id, status: next });
      await fetchTasks();
      if (selectedTaskId === task.id) await refreshDetails();
    } catch (error) {
      console.error('Error toggling task:', error);
      alert(`Forest Error: ${error}`);
    }
  };

  const toggleUrgent = async (task: Task) => {
    try {
      await invoke('set_task_urgent', { taskId: task.id, urgent: !task.urgent });
      await fetchTasks();
      if (selectedTaskId === task.id) await refreshDetails();
    } catch (error) {
      console.error('Error toggling urgent:', error);
      alert(`Forest Error: ${error}`);
    }
  };

  const saveTaskEdits = async () => {
    if (!selectedTaskId || !details) return;
    const t = details.task;
    const newTitle = editTitle.trim() || t.title;
    const newDesc = editDesc || null;
    const newDeadline = editDeadline || null;
    const oldDeadline = t.deadline ? t.deadline.slice(0, 10) : null;
    if (newTitle === t.title && (t.description || null) === newDesc && oldDeadline === newDeadline) return;
    try {
      await invoke('update_task', { taskId: selectedTaskId, title: newTitle, description: newDesc, deadline: newDeadline });
      await refreshDetails();
      await fetchTasks();
    } catch (error) {
      console.error('Error updating task:', error);
      alert(`Forest Error: ${error}`);
    }
  };

  const deleteTask = async (task: Task) => {
    if (!confirm(`Uproot "${task.title}"? This cannot be undone.`)) return;
    try {
      await invoke('delete_task', { taskId: task.id });
      if (selectedTaskId === task.id) { setSelectedTaskId(null); setDetails(null); }
      await fetchTasks();
    } catch (error) {
      console.error('Error deleting task:', error);
      alert(`Forest Error: ${error}`);
    }
  };

  const clearCompleted = async () => {
    if (!confirm('Sweep away ALL completed tasks? This cannot be undone.')) return;
    try {
      await invoke('clear_completed');
      if (details?.task.status === 'Done') { setSelectedTaskId(null); setDetails(null); }
      await fetchTasks();
    } catch (error) {
      console.error('Error clearing completed:', error);
      alert(`Forest Error: ${error}`);
    }
  };

  const updateCategory = async (newCatId: number | null) => {
    if (!selectedTaskId) return;
    try {
      await invoke('update_task_category', { taskId: selectedTaskId, categoryId: newCatId });
      await refreshDetails();
      await fetchTasks();
    } catch (error) {
      console.error('Error updating category:', error);
      alert(`Forest Error: ${error}`);
    }
  };

  const refreshDetails = async () => {
    if (!selectedTaskId) return;
    const result: TaskDetails = await invoke('get_task_details', { id: selectedTaskId });
    setDetails(result);
  };

  const openFile = async (path: string) => {
    try {
      await invoke('open_path', { path });
    } catch (error) {
      console.error('Error opening path:', error);
      alert(`Forest Error: ${error}`);
    }
  };

  // ---------- filtering & grouping ----------
  const filteredTasks = tasks
    .filter(t => (activeCategory ? t.category_id === activeCategory : true))
    .filter(t => (activeTag ? t.tags.includes(activeTag) : true));

  const activeTasks = filteredTasks.filter(t => t.status !== 'Done');
  const weekCutoff = startOfDay(new Date());
  weekCutoff.setDate(weekCutoff.getDate() - 7);
  const doneTasks = filteredTasks.filter(t => t.status === 'Done' && t.completed_at && new Date(t.completed_at) >= weekCutoff);

  const groups: Record<string, Task[]> = { overdue: [], today: [], week: [], nextweek: [], later: [], someday: [] };
  for (const t of activeTasks) {
    if (!t.deadline) { groups.someday.push(t); continue; }
    const diff = dueDiffDays(t.deadline);
    if (diff < 0) groups.overdue.push(t);
    else if (diff === 0) groups.today.push(t);
    else if (diff <= 7) groups.week.push(t);
    else if (diff <= 14) groups.nextweek.push(t);
    else groups.later.push(t);
  }
  Object.keys(groups).forEach(k => groups[k].sort(sortTasks));

  // ---------- stats ----------
  const completedDates = tasks
    .filter(t => t.status === 'Done' && t.completed_at)
    .map(t => new Date(t.completed_at as string));
  const withinLastDays = (n: number) => {
    const start = startOfDay(new Date());
    start.setDate(start.getDate() - (n - 1));
    return completedDates.filter(d => d >= start).length;
  };
  const statsToday = completedDates.filter(d => isSameDay(d, new Date())).length;
  const statsWeek = withinLastDays(7);
  const statsMonth = withinLastDays(30);
  const statsYear = withinLastDays(365);
  const statsAll = completedDates.length;

  const last14 = Array.from({ length: 14 }, (_, i) => {
    const d = startOfDay(new Date());
    d.setDate(d.getDate() - (13 - i));
    const count = completedDates.filter(cd => isSameDay(cd, d)).length;
    return { label: d.toLocaleDateString(undefined, { weekday: 'narrow' }), count };
  });
  const maxCount = Math.max(1, ...last14.map(x => x.count));

  const doneByCat: Record<string, number> = {};
  for (const t of tasks.filter(t => t.status === 'Done')) {
    const k = t.category_name || 'Wildforest (no grove)';
    doneByCat[k] = (doneByCat[k] || 0) + 1;
  }
  const topGrove = Object.entries(doneByCat).sort((a, b) => b[1] - a[1])[0];
  const inProgressCount = tasks.filter(t => t.status === 'In Progress').length;
  const waitingCount = tasks.filter(t => t.status === 'Waiting').length;
  const urgentCount = tasks.filter(t => t.urgent && t.status !== 'Done').length;

  if (loading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh', backgroundColor: '#0c1a1c', color: '#f2ede0' }}>
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontSize: '3rem', marginBottom: '1rem' }}>🌿</div>
          <p style={{ fontSize: '1.2rem', fontStyle: 'italic', fontFamily: 'Lora, serif' }}>Entering the forest...</p>
        </div>
      </div>
    );
  }

  const renderTaskCard = (task: Task, doneStyle: boolean) => (
    <div key={task.id} onClick={() => selectTask(task.id)} onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); selectTask(task.id); } }} role="button" tabIndex={0} aria-pressed={selectedTaskId === task.id} className={`task-card ${doneStyle ? 'done-card' : ''} ${selectedTaskId === task.id ? 'selected' : ''}`}>
      <div className="task-main">
        <input
          type="checkbox"
          className="done-check"
          checked={task.status === 'Done'}
          onClick={(e) => e.stopPropagation()}
          onChange={() => toggleTaskDone(task)}
          title={task.status === 'Done' ? 'Mark as Not Done' : 'Mark as Done'}
          aria-label={task.status === 'Done' ? 'Mark as Not Done' : 'Mark as Done'}
        />
        <div className="task-info">
          <h3 className={task.status === 'Done' ? 'done-title' : ''}>
            {task.urgent && <span className="urgent-flame" title="Urgent">🔥</span>}
            {task.title}
            {task.recurrence && <span style={{ fontSize: '0.7rem', opacity: 0.5, marginLeft: '0.4rem' }}>🔄 {task.recurrence}</span>}
          </h3>
          <div className="tag-row">
            {task.category_name && <span className="tag-pill">{task.category_name}</span>}
            {task.tags.map(t => <span key={t} className="tag-pill">#{t}</span>)}
          </div>
          {task.subtasks && task.subtasks.length > 0 && (
            <div className="subtask-list">
              {task.subtasks.map(st => (
                <label key={st.id} className="subtask-row" onClick={(e) => e.stopPropagation()}>
                  <input type="checkbox" checked={st.is_completed} onChange={() => toggleSubtask(st.id)} />
                  <span style={{ textDecoration: st.is_completed ? 'line-through' : 'none', opacity: st.is_completed ? 0.45 : 1 }}>{st.title}</span>
                </label>
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="task-meta">
        {task.deadline && <span className={`due-badge ${dueClass(task.deadline)}`}>{fmtDue(task.deadline)}</span>}
        <span className={`status-pill status-${task.status.replace(/\s/g, '')}`}>{task.status}</span>
        <button onClick={(e) => { e.stopPropagation(); deleteTask(task); }} className="btn-icon" title="Delete task" aria-label="Delete task" style={{ fontSize: '0.85rem', opacity: 0.6 }}>🗑️</button>
        <div style={{ color: '#7fd8cc', fontSize: '1.1rem' }}>→</div>
      </div>
    </div>
  );

  return (
    <div className="app-container">
      <div className={`main-content ${selectedTaskId ? 'main-shifted' : ''}`}>
        <header className="header">
          <div className="header-buttons">
            <button onClick={() => setShowForm(!showForm)} className="btn-plant" style={{ padding: '0.45rem 1.25rem' }}>
              {showForm ? '✕ Close' : '＋ Plant a Seed'}
            </button>
            <button onClick={() => setShowStats(true)} className="btn-small btn-gold-outline">🌿 Stats</button>
            <button onClick={() => setShowCatModal(true)} className="btn-small">Manage Grove</button>
            <button onClick={() => setShowTagModal(true)} className="btn-small">Manage Tags</button>
          </div>
        </header>

        <main>
          <div className="search-bar">
            <span style={{ color: 'var(--forest-light)' }}>🔍</span>
            <input id="search-input" type="search" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Search tasks, roots, notes, tags…" aria-label="Search tasks, roots, notes and tags" />
            {searchQuery && <button className="btn-icon" onClick={() => setSearchQuery('')} title="Clear search" aria-label="Clear search">✕</button>}
          </div>

          {showForm && (
            <form onSubmit={addTask} className="seed-form">
              <div className="form-grid">
                <div className="full-width">
                  <label htmlFor="f-title">New Seed</label>
                  <input id="f-title" type="text" value={title} onChange={(e) => setTitle(e.target.value)} className="input-serif" placeholder="What will grow today?" />
                </div>
                <div className="full-width">
                  <label htmlFor="f-desc">Description</label>
                  <textarea id="f-desc" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Additional details about this seed..." />
                </div>
              </div>

              <div className="form-grid">
                <div>
                  <label htmlFor="f-status">Growth Stage</label>
                  <select id="f-status" value={status} onChange={(e) => setStatus(e.target.value)}>
                    <option>To Do</option>
                    <option>In Progress</option>
                    <option>Waiting</option>
                    <option>Done</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="f-category">Category</label>
                  <select id="f-category" value={selectedCategoryId || ''} onChange={(e) => setSelectedCategoryId(Number(e.target.value) || null)}>
                    <option value="">None</option>
                    {categories.map(cat => <option key={cat.id} value={cat.id}>{cat.name}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="f-recurrence">Recurrence</label>
                  <select id="f-recurrence" value={recurrence || ''} onChange={(e) => setRecurrence(e.target.value || null)}>
                    <option value="">None</option>
                    <option value="Daily">Daily</option>
                    <option value="Weekly">Weekly</option>
                    <option value="Monthly">Monthly</option>
                    <option value="Yearly">Yearly</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="f-deadline">Deadline</label>
                  <input id="f-deadline" type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
                </div>
                <div className="urgent-box">
                  <label style={{ marginBottom: 0 }}>
                    <input type="checkbox" className="done-check" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} />
                    <span>🔥 Urgent</span>
                  </label>
                </div>
              </div>

              <div style={{ marginBottom: '0.75rem' }}>
                <label htmlFor="f-newtag">Tags</label>
                <div className="tag-row" style={{ marginBottom: '0.4rem' }}>
                  {tags.map(tag => (
                    <label key={tag.id} className={`tag-pill clickable ${selectedTags.includes(tag.id) ? 'active' : ''}`}>
                      <input type="checkbox" className="hidden-check" checked={selectedTags.includes(tag.id)} onChange={() => setSelectedTags(prev => prev.includes(tag.id) ? prev.filter(id => id !== tag.id) : [...prev, tag.id])} />
                      #{tag.name}
                    </label>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: '0.5rem', position: 'relative' }}>
                  <input
                    type="text"
                    id="f-newtag"
                    value={newTagInput}
                    onChange={(e) => setNewTagInput(e.target.value)}
                    placeholder="Type to see existing tags…"
                    style={{ maxWidth: '220px' }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        if (tagSuggestions.length > 0) { selectTag(tagSuggestions[0]); } else { quickAddTag(); }
                      }
                    }}
                  />
                  <button type="button" onClick={() => tagSuggestions.length > 0 ? selectTag(tagSuggestions[0]) : quickAddTag()} className="btn-plant" style={{ padding: '0.4rem 0.9rem', fontSize: '0.8rem' }}>＋ Tag</button>
                  {tagSuggestions.length > 0 && (
                    <div className="tag-suggestions">
                      <div style={{ fontSize: '0.6rem', color: 'var(--forest-light)', padding: '0.3rem 0.75rem 0.15rem', textTransform: 'uppercase', letterSpacing: '0.08em' }}>Existing tags</div>
                      {tagSuggestions.map(t => (
                        <div key={t.id} className="tag-suggestion" onClick={() => selectTag(t)}>#{t.name}</div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="form-grid">
                <div>
                  <label htmlFor="f-subtasks">Initial Roots (Subtasks, one per line)</label>
                  <textarea id="f-subtasks" value={initialSubtasks} onChange={(e) => setInitialSubtasks(e.target.value)} placeholder={'Root 1\nRoot 2\nRoot 3'} />
                </div>
                <div>
                  <label htmlFor="f-note">Initial Whisper (Note)</label>
                  <textarea id="f-note" value={initialNotes} onChange={(e) => setInitialNotes(e.target.value)} placeholder="Any initial thoughts..." />
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button type="submit" className="btn-plant">Plant Seed</button>
              </div>
            </form>
          )}

          <div className="tabs-container">
            <button onClick={() => setActiveCategory(null)} className={`tab ${activeCategory === null ? 'active' : ''}`}>All Groves</button>
            {categories.map(cat => (
              <button
                key={cat.id}
                onClick={() => setActiveCategory(cat.id)}
                className={`tab ${activeCategory === cat.id ? 'active' : ''}`}
                style={activeCategory === cat.id ? { backgroundColor: cat.color || '#e0b070' } : {}}
              >
                {cat.name}
              </button>
            ))}
          </div>

          {tags.length > 0 && (
            <div className="tabs-container" style={{ marginTop: '0.4rem' }}>
              <span style={{ color: 'var(--forest-light)', fontSize: '0.75rem', alignSelf: 'center' }}>🏷️</span>
              <button onClick={() => setActiveTag(null)} className={`tab ${activeTag === null ? 'active' : ''}`}>All tags</button>
              {tags.map(tag => (
                <button
                  key={tag.id}
                  onClick={() => setActiveTag(activeTag === tag.name ? null : tag.name)}
                  className={`tab ${activeTag === tag.name ? 'active' : ''}`}
                >
                  #{tag.name}
                </button>
              ))}
            </div>
          )}

          <div className="task-list">
            {searchResults !== null ? (
              <>
                <div className="group-header">
                  <span>🔍 Search Results</span>
                  <span className="group-count">{searchResults.length}</span>
                </div>
                {searchResults.length === 0 ? (
                  <p className="font-serif" style={{ color: 'var(--forest-light)', fontStyle: 'italic', textAlign: 'center', padding: '2rem 0' }}>
                    Nothing in the forest matches "{searchQuery}".
                  </p>
                ) : (
                  searchResults.map(task => renderTaskCard(task, task.status === 'Done'))
                )}
              </>
            ) : (
              <>
                {GROUP_ORDER.filter(g => groups[g].length > 0).map(g => (
                  <div key={g}>
                    <div className={`group-header ${GROUP_META[g].cls}`}>
                      <span>{GROUP_META[g].icon} {GROUP_META[g].title}</span>
                      <span className="group-count">{groups[g].length}</span>
                    </div>
                    {groups[g].map(task => renderTaskCard(task, false))}
                  </div>
                ))}

                {activeTasks.length === 0 && (
                  <div style={{ textAlign: 'center', padding: '3rem 0', background: 'rgba(14, 28, 30, 0.4)', borderRadius: '24px', border: '2px dashed rgba(127, 216, 204, 0.35)' }}>
                    <div style={{ fontSize: '2.5rem', marginBottom: '0.75rem' }}>🍂</div>
                    <p className="font-serif" style={{ color: 'var(--forest-light)', fontSize: '1.25rem', fontStyle: 'italic' }}>
                      {activeCategory || activeTag ? 'Nothing matches this filter.' : 'The forest is quiet. Plant a seed to begin.'}
                    </p>
                  </div>
                )}

                {doneTasks.length > 0 && (
                  <div style={{ marginTop: '1.25rem' }}>
                    <div className="group-header">
                      <span>🌳 Fallen Logs — last 7 days</span>
                      <span style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <span className="group-count">{doneTasks.length}</span>
                        <button className="btn-icon" onClick={clearCompleted} title="Sweep away all completed tasks" aria-label="Sweep away all completed tasks">🧹</button>
                      </span>
                    </div>
                    {doneTasks.map(task => (
                      <div key={task.id}>
                        {renderTaskCard(task, true)}
                        {task.completed_at && (
                          <div style={{ fontSize: '0.65rem', color: '#6b7c5c', fontStyle: 'italic', margin: '-0.3rem 0 0.5rem 3rem' }}>
                            completed {new Date(task.completed_at).toLocaleDateString()}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </main>
      </div>

      {selectedTaskId && details && (
        <aside className="detail-panel" aria-label="Task details">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1.25rem', gap: '0.5rem' }}>
            <input
              className="detail-title"
              aria-label="Task title"
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              onBlur={saveTaskEdits}
              placeholder="Task title"
            />
            <div style={{ display: 'flex', gap: '0.4rem', flexShrink: 0 }}>
              <button onClick={() => deleteTask(details.task)} className="btn-close btn-danger" title="Uproot (delete) task" aria-label="Delete this task">🗑️</button>
              <button onClick={() => setSelectedTaskId(null)} className="btn-close" title="Close details" aria-label="Close details">✕</button>
            </div>
          </div>

          <div style={{ marginBottom: '1.25rem' }}>
            <label style={{ fontWeight: 'bold', textTransform: 'uppercase', letterSpacing: '0.1em', fontSize: '0.75rem' }}>Mark as Done</label>
            <label className="done-toggle">
              <input type="checkbox" checked={details.task.status === 'Done'} onChange={(e) => updateStatus(e.target.checked ? 'Done' : 'To Do')} />
              <span>{details.task.status === 'Done' ? '🌳 Done — tap to regrow' : '🌱 Still growing'}</span>
            </label>
          </div>

          <div style={{ marginBottom: '1.25rem' }}>
            <label style={{ fontWeight: 'bold', textTransform: 'uppercase', letterSpacing: '0.1em', fontSize: '0.75rem' }}>Priority</label>
            <label className={`done-toggle urgent-toggle ${details.task.urgent ? 'on' : ''}`}>
              <input type="checkbox" checked={details.task.urgent} onChange={() => toggleUrgent(details.task)} />
              <span>{details.task.urgent ? '🔥 Urgent — front of the line' : 'Mark as 🔥 Urgent'}</span>
            </label>
          </div>

          <div style={{ marginBottom: '1.25rem' }}>
            <label style={{ fontWeight: 'bold', textTransform: 'uppercase', letterSpacing: '0.1em', fontSize: '0.75rem' }} htmlFor="d-deadline">Due Date</label>
            <input id="d-deadline" type="date" value={editDeadline} onChange={(e) => setEditDeadline(e.target.value)} onBlur={saveTaskEdits} />
            {details.task.deadline && (
              <div style={{ marginTop: '0.4rem' }}>
                <span className={`due-badge big ${dueClass(details.task.deadline)}`}>{fmtDue(details.task.deadline)}</span>
              </div>
            )}
          </div>

          <div style={{ marginBottom: '1.25rem' }}>
            <label style={{ fontWeight: 'bold', textTransform: 'uppercase', letterSpacing: '0.1em', fontSize: '0.75rem' }} htmlFor="d-desc">Description</label>
            <textarea id="d-desc" value={editDesc} onChange={(e) => setEditDesc(e.target.value)} onBlur={saveTaskEdits} placeholder="Add details about this seed..." />
          </div>

          <div style={{ marginBottom: '1.25rem' }}>
            <label style={{ fontWeight: 'bold', textTransform: 'uppercase', letterSpacing: '0.1em', fontSize: '0.75rem' }}>Category</label>
            <select value={details.task.category_id || ''} onChange={(e) => updateCategory(Number(e.target.value) || null)}>
              <option value="">No Category</option>
              {categories.map(cat => <option key={cat.id} value={cat.id}>{cat.name}</option>)}
            </select>
          </div>

          <div style={{ marginBottom: '1.25rem' }}>
            <label style={{ fontWeight: 'bold', textTransform: 'uppercase', letterSpacing: '0.1em', fontSize: '0.75rem' }}>Roots (Subtasks)</label>
            <form onSubmit={addSubtask} style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.75rem' }}>
              <input id="d-subtask" type="text" value={subtaskTitle} onChange={(e) => setSubtaskTitle(e.target.value)} placeholder="Add a root..." aria-label="New subtask title" />
              <button type="submit" className="btn-plant" aria-label="Add subtask" style={{ padding: '0.5rem', width: '40px', height: '40px', borderRadius: '10px', flexShrink: 0 }}>＋</button>
            </form>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {details.subtasks.map(st => (
                <div key={st.id} style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', background: 'rgba(8, 18, 20, 0.45)', padding: '0.55rem 0.75rem', borderRadius: '10px' }}>
                  <input type="checkbox" className="done-check" checked={st.is_completed} onChange={() => toggleSubtask(st.id)} />
                  <span style={{ fontSize: '0.85rem', textDecoration: st.is_completed ? 'line-through' : 'none', color: st.is_completed ? '#6b7c5c' : 'var(--cream)' }}>{st.title}</span>
                </div>
              ))}
            </div>
          </div>

          <div style={{ marginBottom: '1.25rem' }}>
            <label style={{ fontWeight: 'bold', textTransform: 'uppercase', letterSpacing: '0.1em', fontSize: '0.75rem' }}>Forest Paths (Links)</label>
            <form onSubmit={addFileLink} style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginBottom: '0.75rem' }}>
              <input id="d-path" type="text" value={filePath} onChange={(e) => setFilePath(e.target.value)} placeholder="/path/to/file or C:\\path\\to\\file" aria-label="File or folder path" />
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <input id="d-flabel" type="text" value={fileLabel} onChange={(e) => setFileLabel(e.target.value)} placeholder="Label" aria-label="Link label" />
                <button type="submit" className="btn-plant" style={{ padding: '0.4rem 1rem', fontSize: '0.8rem' }}>Add</button>
              </div>
            </form>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {details.links.map(link => (
                <div key={link.id} onClick={() => openFile(link.path)} style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', background: 'rgba(8, 18, 20, 0.45)', padding: '0.55rem 0.75rem', borderRadius: '10px', cursor: 'pointer' }}>
                  <span style={{ fontSize: '1.1rem' }}>🌲</span>
                  <div style={{ overflow: 'hidden' }}>
                    <div style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--cream)' }}>{link.label || 'Local Path'}</div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--forest-light)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{link.path}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div style={{ marginBottom: '1.25rem' }}>
            <label style={{ fontWeight: 'bold', textTransform: 'uppercase', letterSpacing: '0.1em', fontSize: '0.75rem' }}>Forest Whispers (Notes)</label>
            <form onSubmit={addNote} style={{ marginBottom: '0.75rem' }}>
              <textarea id="d-note" value={noteContent} onChange={(e) => setNoteContent(e.target.value)} style={{ minHeight: '70px' }} placeholder="Write a whisper..." aria-label="New note" />
              <button type="submit" className="btn-plant" style={{ width: '100%', marginTop: '0.5rem', padding: '0.5rem', fontSize: '0.85rem' }}>Post Note</button>
            </form>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {details.notes.map(note => (
                <div key={note.id} style={{ background: 'rgba(8, 18, 20, 0.45)', padding: '0.75rem', borderRadius: '10px', borderLeft: '3px solid var(--oak-gold)' }}>
                  <div style={{ fontSize: '0.6rem', color: 'var(--forest-light)', marginBottom: '0.35rem', textTransform: 'uppercase' }}>{new Date(note.timestamp).toLocaleString()}</div>
                  <div style={{ fontSize: '0.85rem', fontStyle: 'italic', lineHeight: 1.5 }}>{note.content}</div>
                </div>
              ))}
            </div>
          </div>
        </aside>
      )}

      {showStats && (
        <div className="modal-overlay" onClick={() => setShowStats(false)}>
          <div className="modal stats-modal" role="dialog" aria-modal="true" aria-label="Growth Rings statistics" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.1rem' }}>
              <h2 className="font-serif" style={{ marginBottom: 0 }}>📊 Growth Rings</h2>
              <button className="btn-close" onClick={() => setShowStats(false)} aria-label="Close statistics">✕</button>
            </div>

            <div className="stat-grid">
              <div className="stat-card"><div className="stat-num">{statsToday}</div><div className="stat-label">Today</div></div>
              <div className="stat-card"><div className="stat-num">{statsWeek}</div><div className="stat-label">This Week</div></div>
              <div className="stat-card"><div className="stat-num">{statsMonth}</div><div className="stat-label">This Month</div></div>
              <div className="stat-card"><div className="stat-num">{statsYear}</div><div className="stat-label">This Year</div></div>
              <div className="stat-card"><div className="stat-num">{statsAll}</div><div className="stat-label">Forever 🌲</div></div>
            </div>

            <h3 className="stat-section">Daily completions — last 14 days</h3>
            <div className="chart-row">
              {last14.map((d, i) => (
                <div key={i} className="chart-col" title={`${d.count} completed`}>
                  <div className="chart-count">{d.count > 0 ? d.count : ''}</div>
                  <div className="chart-bar" style={{ height: `${d.count > 0 ? Math.max(10, (d.count / maxCount) * 90) : 3}px` }} />
                  <div className="chart-day">{d.label}</div>
                </div>
              ))}
            </div>

            <div className="stat-insights">
              {topGrove && <div>🏆 Most productive grove: <b>{topGrove[0]}</b> ({topGrove[1]} completed)</div>}
              <div>🌱 {tasks.filter(t => t.status !== 'Done').length} active · 🔄 {inProgressCount} in progress · ⏳ {waitingCount} waiting{urgentCount > 0 ? ` · 🔥 ${urgentCount} urgent` : ''}</div>
            </div>
          </div>
        </div>
      )}

      {showCatModal && (
        <div className="modal-overlay" onClick={() => setShowCatModal(false)}>
          <div className="modal" role="dialog" aria-modal="true" aria-label="Manage groves" onClick={(e) => e.stopPropagation()}>
            <h2 className="font-serif">{editingCatId ? 'Edit Grove' : 'Create New Grove'}</h2>
            <form onSubmit={createCategory} style={{ display: 'flex', flexDirection: 'column', gap: '1rem', marginBottom: '1.25rem' }}>
              <div style={{ display: 'flex', gap: '0.75rem' }}>
                <div style={{ flex: 1 }}>
                  <label>Category Name</label>
                  <input type="text" value={newCatName} onChange={(e) => setNewCatName(e.target.value)} placeholder="e.g. Deep Work" />
                </div>
                <div style={{ width: '70px' }}>
                  <label>Color</label>
                  <input type="color" value={newCatColor} onChange={(e) => setNewCatColor(e.target.value)} style={{ height: '42px', padding: '2px' }} />
                </div>
              </div>
              <div style={{ display: 'flex', gap: '0.75rem' }}>
                <button type="button" onClick={() => { setShowCatModal(false); setEditingCatId(null); setNewCatName(''); }} className="btn-small" style={{ flex: 1, padding: '0.8rem' }}>Cancel</button>
                <button type="submit" className="btn-plant" style={{ flex: 1, padding: '0.8rem' }}>{editingCatId ? 'Update' : 'Plant'} Grove</button>
              </div>
            </form>
            <div style={{ borderTop: '1px solid rgba(127, 216, 204, 0.2)', paddingTop: '1rem' }}>
              <h3 style={{ fontSize: '0.8rem', fontWeight: 'bold', color: 'var(--forest-light)', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: '0.6rem', fontStyle: 'italic' }}>Existing Groves</h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', maxHeight: '220px', overflowY: 'auto' }}>
                {categories.map(cat => (
                  <div key={cat.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'rgba(8, 18, 20, 0.45)', padding: '0.6rem 0.75rem', borderRadius: '10px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                      <div style={{ width: '0.7rem', height: '0.7rem', borderRadius: '50%', backgroundColor: cat.color || '#e0b070' }} />
                      <span style={{ fontSize: '0.85rem' }}>{cat.name}</span>
                    </div>
                    <div style={{ display: 'flex', gap: '0.4rem' }}>
                      <button onClick={() => { setEditingCatId(cat.id); setNewCatName(cat.name); setNewCatColor(cat.color || '#e0b070'); }} className="btn-icon" aria-label={`Edit grove ${cat.name}`}>✏️</button>
                      <button onClick={() => deleteCategory(cat.id)} className="btn-icon" aria-label={`Delete grove ${cat.name}`}>🗑️</button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {showTagModal && (
        <div className="modal-overlay" onClick={() => setShowTagModal(false)}>
          <div className="modal" role="dialog" aria-modal="true" aria-label="Manage tags" onClick={(e) => e.stopPropagation()}>
            <h2 className="font-serif">{editingTagId ? 'Edit Tag' : 'Create New Tag'}</h2>
            <form onSubmit={createTag} style={{ display: 'flex', flexDirection: 'column', gap: '1rem', marginBottom: '1.25rem' }}>
              <div>
                <label>Tag Name</label>
                <input type="text" value={newTagName} onChange={(e) => setNewTagName(e.target.value)} placeholder="e.g. Urgent, Personal, Work" />
              </div>
              <div style={{ display: 'flex', gap: '0.75rem' }}>
                <button type="button" onClick={() => { setShowTagModal(false); setEditingTagId(null); setNewTagName(''); }} className="btn-small" style={{ flex: 1, padding: '0.8rem' }}>Cancel</button>
                <button type="submit" className="btn-plant" style={{ flex: 1, padding: '0.8rem' }}>{editingTagId ? 'Update' : 'Add'} Tag</button>
              </div>
            </form>
            <div style={{ borderTop: '1px solid rgba(127, 216, 204, 0.2)', paddingTop: '1rem' }}>
              <h3 style={{ fontSize: '0.8rem', fontWeight: 'bold', color: 'var(--forest-light)', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: '0.6rem', fontStyle: 'italic' }}>Existing Tags</h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', maxHeight: '220px', overflowY: 'auto' }}>
                {tags.map(tag => (
                  <div key={tag.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'rgba(8, 18, 20, 0.45)', padding: '0.6rem 0.75rem', borderRadius: '10px' }}>
                    <span style={{ fontSize: '0.85rem' }}>#{tag.name}</span>
                    <div style={{ display: 'flex', gap: '0.4rem' }}>
                      <button onClick={() => { setEditingTagId(tag.id); setNewTagName(tag.name); }} className="btn-icon" aria-label={`Edit tag ${tag.name}`}>✏️</button>
                      <button onClick={() => deleteTag(tag.id)} className="btn-icon" aria-label={`Delete tag ${tag.name}`}>🗑️</button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
