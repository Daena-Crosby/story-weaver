import { createContext, useContext } from 'react';
import type { Project } from '../services/projects';

export const ProjectContext = createContext<Project | null>(null);

export function useCurrentProject(): Project {
  const project = useContext(ProjectContext);
  if (!project) throw new Error('Used outside a project route');
  return project;
}
