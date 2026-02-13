export interface GiteaUserRef {
  login?: string | null;
}

export interface GiteaLabelRef {
  name?: string | null;
  color?: string | null;
}

export interface GiteaIssueSummary {
  number: number;
  title: string;
  body?: string | null;
  state?: string | null;
  html_url?: string | null;
  updated_at?: string | null;
  assignees?: GiteaUserRef[] | null;
  labels?: GiteaLabelRef[] | null;
}

export interface GiteaIssueLink {
  issueNumber: number;
  taskId: string;
  taskName: string;
}
