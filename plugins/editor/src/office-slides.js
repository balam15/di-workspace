import {loadPresentation,getSlides} from '@office-kit/pptx';
import {renderSlideToSvg} from '@office-kit/pptx-preview';
// Render the current slide only, as an image (not executable inline SVG).
export async function openSlideDeck(bytes){
 const presentation=await loadPresentation(bytes.slice()),slides=getSlides(presentation);
 return {count:slides.length,render(index){if(!Number.isInteger(index)||index<0||index>=slides.length)throw Error('Invalid slide');const svg=renderSlideToSvg(presentation,slides[index]);if(typeof svg!=='string'||!svg.includes('<svg'))throw Error('Invalid slide rendering');return svg;}};
}
