import { describe, expect, test } from 'bun:test';
import { planScreenGaps, type FlowBlock } from '../../../../components/docs/extensions/di-page-plan';
const page = { height: 1056, top: 96, bottom: 96, gap: 24 };
const block = (pos: number, top: number, bottom: number, explicit = false): FlowBlock => ({ pos, top, bottom, explicit });
describe('DI screen-only pagination', () => {
    test('short content does not add pages', () => expect(planScreenGaps([block(0,0,100)],page)).toEqual([]));
    test('explicit break moves next block', () => expect(planScreenGaps([block(0,0,200),block(1,220,230,true),block(2,250,350)],page)).toEqual([{pos:2,height:830,stripeTop:710}]));
    test('automatic break before a fitting block', () => expect(planScreenGaps([block(0,0,800),block(1,810,900)],page)).toEqual([{pos:1,height:270,stripeTop:150}]));
    test('tall block remains intact and following block gets boundary', () => expect(planScreenGaps([block(0,0,1200),block(1,1210,1250)],page)).toEqual([{pos:1,height:216,stripeTop:96}]));
    test('multiple explicit breaks are cumulative', () => expect(planScreenGaps([block(0,0,100),block(1,110,120,true),block(2,130,140,true),block(3,150,160)],page)).toEqual([{pos:2,height:950,stripeTop:830},{pos:3,height:1060,stripeTop:940}]));
    test('invalid geometry is rejected', () => expect(planScreenGaps([block(0,0,100)],{...page,height:0})).toEqual([]));
});

describe('DI RC6 TOC pagination', () => {
    test('large TOC is fragmented by rows and keeps its title on the first page', () => {
        const blocks: FlowBlock[] = [{...block(0,0,40),keepWithNext:true}];
        for(let row=0;row<71;row++) blocks.push({...block(1,50+row*26,76+row*26),row});
        const gaps=planScreenGaps(blocks,page);
        expect(gaps.length).toBe(2);
        expect(gaps.every(g=>g.pos===1 && g.row!==undefined && g.row>0)).toBe(true);
    });
    test('heading near page end moves with first TOC entry',()=>{
        const gaps=planScreenGaps([block(0,0,800),{...block(1,810,840),keepWithNext:true},{...block(2,850,880),row:0}],page);
        expect(gaps.map(g=>g.pos)).toEqual([1]);
    });
    test('oversized unsplittable block does not leave a heading on an empty page',()=>{
        const gaps=planScreenGaps([{...block(0,0,40),keepWithNext:true},block(1,50,1400),block(2,1410,1450)],page);
        expect(gaps.map(g=>g.pos)).toEqual([2]);
    });
});
