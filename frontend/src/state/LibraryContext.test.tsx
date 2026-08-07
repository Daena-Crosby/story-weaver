import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { LibraryProvider, useLibrary } from './LibraryContext';

function Harness() {
  const { books, createBook, setCurrentBookId, addChapter, updateChapterContent, saveChapterVersion } = useLibrary();
  const book = books[0];
  return <>
    <button onClick={() => createBook({ title: 'Test Book', genre: 'Fantasy', synopsis: '' })}>create</button>
    {book && <button onClick={() => { setCurrentBookId(book.id); addChapter({ number: 1, title: 'One', status: 'draft', scenes: [] }); }}>chapter</button>}
    {book?.chapters[0] && <button onClick={() => updateChapterContent(book.chapters[0].id, '<p>One two three</p>')}>write</button>}
    {book?.chapters[0] && <button onClick={() => saveChapterVersion(book.chapters[0].id)}>snapshot</button>}
    <output>{JSON.stringify(books)}</output>
  </>;
}

describe('LibraryContext', () => {
  beforeEach(() => localStorage.clear());
  it('calculates prose word counts and saves snapshots', () => {
    render(<LibraryProvider><Harness /></LibraryProvider>);
    fireEvent.click(screen.getByText('create'));
    fireEvent.click(screen.getByText('chapter'));
    fireEvent.click(screen.getByText('write'));
    fireEvent.click(screen.getByText('snapshot'));
    const data = JSON.parse(screen.getByRole('status').textContent ?? '[]');
    expect(data[0].chapters[0].wordCount).toBe(3);
    expect(data[0].chapters[0].versions).toHaveLength(1);
  });
});
