// MOCK TEXT. This is not the privacy notice and must be replaced before anyone is asked to accept
// it. It deliberately describes no real data practice. The real text must say what #109 and #108
// list (what is stored, why, for how long and who can see it) and be approved before launch.
// To change the notice, edit only this file.

export const NOTICE_IS_PLACEHOLDER = true;

export interface NoticeSection {
  title: string;
  paragraphs: string[];
}

const MOCK = "This is sample text that shows how a paragraph of the notice will look.";
const MORE = "The final wording will be added here later, after the club has approved it.";

export const NOTICE_SECTIONS: NoticeSection[] = [
  { title: "Sample section: what we collect", paragraphs: [`${MOCK} ${MORE}`, MOCK] },
  { title: "Sample section: why we use it", paragraphs: [`${MOCK} ${MORE}`] },
  { title: "Sample section: how long we keep it", paragraphs: [`${MOCK} ${MORE}`] },
  { title: "Sample section: who can see it", paragraphs: [MOCK, MORE] },
  { title: "Sample section: your choices", paragraphs: [`${MOCK} ${MORE}`] },
];
