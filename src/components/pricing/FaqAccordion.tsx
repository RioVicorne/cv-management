// Accordion FAQ cho /pricing (yêu cầu owner 09-11): mặc định chỉ hiện câu hỏi
// (1 dòng/câu, chevron phải), click mở đáp án BÊN DƯỚI, cùng lúc chỉ 1 câu mở,
// đóng bằng cách click lại. Animation mượt bằng grid-template-rows 0fr→1fr
// (không đo height bằng JS), chevron xoay 180°, respect reduced-motion.
// Chỉ dùng react + lucide-react (đã trong optimizeDeps — ADR-192).

import { useState } from 'react';
import { ChevronDownIcon } from 'lucide-react';

export interface FaqItem {
  q: string;
  a: string;
}

interface FaqAccordionProps {
  faqs: FaqItem[];
}

export default function FaqAccordion({ faqs }: FaqAccordionProps) {
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  const toggle = (i: number) => setOpenIndex((cur) => (cur === i ? null : i));

  return (
    <div className="mt-4 border-t border-border">
      {faqs.map((faq, i) => {
        const open = openIndex === i;
        return (
          <div key={faq.q} className="border-b border-border">
            <button
              type="button"
              onClick={() => toggle(i)}
              aria-expanded={open}
              aria-controls={`faq-answer-${i}`}
              className="flex min-h-11 w-full items-center justify-between gap-4 rounded-md py-3.5 text-left transition-colors hover:bg-muted/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <span className="text-[14.5px] font-medium">{faq.q}</span>
              <ChevronDownIcon
                className={`size-4 shrink-0 text-foreground/70 transition-transform duration-200 motion-reduce:transition-none ${open ? 'rotate-180' : ''}`}
                aria-hidden="true"
              />
            </button>
            {/* Expand mượt: grid 0fr→1fr, nội dung overflow-hidden — không layout shift */}
            <div
              id={`faq-answer-${i}`}
              role="region"
              className="grid transition-[grid-template-rows] duration-300 ease-out motion-reduce:transition-none"
              style={{ gridTemplateRows: open ? '1fr' : '0fr' }}
            >
              <div className="min-h-0 overflow-hidden">
                <p className="px-1 pb-4 pr-10 text-[13.5px] leading-6 text-foreground/75">{faq.a}</p>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
