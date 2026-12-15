/*
 * Public e-book metadata.
 * Pages are pre-rendered images under pageImageBase: 001.jpg is printed page 1.
 * After replacing the page images, update pageImageVersion (first 12 hex of the SHA-256 of 001.jpg)
 * so browsers stop using cached copies.
 */
(function () {
  'use strict';

  const PRINTED_PAGE_COUNT = 234;

  const chapters = [
    { id: 'particles', name: '助词', start: 1, end: 30, count: 54 },
    { id: 'verbs', name: '动词', start: 33, end: 64, count: 47 },
    { id: 'adjectives', name: '形容词', start: 67, end: 74, count: 11 },
    { id: 'adverbs', name: '副词', start: 76, end: 85, count: 32 },
    { id: 'conjunctions', name: '连词', start: 89, end: 93, count: 28 },
    { id: 'auxiliaries', name: '助动词', start: 97, end: 113, count: 21 },
    { id: 'rentaishi', name: '连体词', start: 117, end: 118, count: 11 },
    { id: 'nouns', name: '名词', start: 119, end: 166, count: 32 },
    { id: 'loanwords', name: '外来语', start: 168, end: 168, count: 2 },
    { id: 'keigo', name: '敬体与敬语', start: 173, end: 177, count: 9 },
    { id: 'patterns', name: '句型', start: 107, end: 196, count: 100 },
    { id: 'interjections', name: '感叹词', start: 201, end: 201, count: 2 },
    { id: 'communication', name: '日常交际表达', start: 205, end: 207, count: 21 }
  ];

  window.EBOOK_DATA = Object.freeze({
    id: 'new-gaokao-japanese-notes',
    title: '新高考日语知识总结与练习',
    shortTitle: '新高考日语电子书',
    description: '扫描版教材阅读器，按书页图片逐页阅读，支持印刷书页定位、缩放与语法索引跳转。',
    sourceNote: '扫描原件无文字层和 PDF 书签，阅读器按书页图片显示；页码映射已按正文、末尾练习和索引页抽样核对。',
    pageImageBase: 'assets/ebook/pages/',
    pageImageExt: 'jpg',
    pageImageVersion: '46ceddd63df7',
    downloadUrl: 'https://wwbfh.lanzoul.com/i3rtV4jpwphi',
    totalPages: PRINTED_PAGE_COUNT,
    printedPageCount: PRINTED_PAGE_COUNT,
    chapters: Object.freeze(chapters.map((chapter) => Object.freeze(chapter)))
  });
})();