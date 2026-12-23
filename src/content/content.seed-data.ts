import type { ContentKey, ContentOf } from './content.schemas.js';

// Nội dung ban đầu, chép từ `Profile/src/lib/i18n/dictionaries.ts` và các component
// trước khi nội dung chuyển vào database. Seed chỉ tạo khi chưa có, không ghi đè.

const intro = {
  en: "Hi, I'm Doanh (haladie), a Frontend Web Developer. I have 1.5 years of experience working on a variety of projects, and this is my personal one. My next goal is to become a Fullstack Developer, and further down the road, Cloud.",
  vi: 'Xin chào, mình là Doanh (haladie), Frontend Web Developer. Hiện tại mình đã có 1.5 năm kinh nghiệm làm việc với nhiều dự án khác nhau và đây là dự án cá nhân của mình. Mục tiêu tiếp theo của mình là Fullstack Developer và xa hơn là Cloud.',
};

const song = { title: 'BAND4BAND', artist: 'Central Cee (feat. Lil Baby)', coverMediaId: null };

export const SEED = {
  home: {
    en: {
      name: 'Nguyễn Doanh',
      role: 'Frontend Developer / FPS Player',
      intro: intro.en,
      snakeCaption: 'Oh no! Mr. Snake eats my contributions!!!',
      songHeading: 'My favorite song!',
      song,
    },
    vi: {
      name: 'Nguyễn Doanh',
      role: 'Frontend Developer / FPS Player',
      intro: intro.vi,
      snakeCaption: 'Ôi không! Chú rắn ăn hết contribution của mình rồi!!!',
      songHeading: 'Bài hát yêu thích của mình!',
      song,
    },
  },
  about: {
    en: {
      title: 'About me',
      subtitle: 'A small introduction, big dreams...',
      quote: 'I used to think air was free until I bought a bag of chips',
      paragraphs: [
        intro.en,
        "I love tinkering with UI (even though I'm not a designer, hehe!). Animations, visualizers, UI libraries,... because I want to please users as much as I can. I also plan to dig deeper into systems because I enjoy logic.",
        "I don't have many hobbies. I like playing games because they give me thrill, tension, and demand some calculation. I'm also into lifting, because a healthy body that doesn't move is a waste. I love chilly rainy days, putting on my favorite playlist and working on something, so good! (when it's hot, please let me turn on the AC 🙃)",
      ],
      follow: 'Follow me to know more about me...',
    },
    vi: {
      title: 'Về bản thân',
      subtitle: 'Giới thiệu nho nhỏ, ước mơ to to...',
      quote: 'Mình đã từng nghĩ không khí là miễn phí cho đến khi mua gói bim bim',
      paragraphs: [
        intro.vi,
        'Mình thích mày mò những thứ về giao diện (dù mình không phải designer hehe!). Đó có thể là những animation, visualizer, UI library,... vì mình phải chiều người dùng nhất có thể mà. Mình còn có ý định tìm hiểu sâu hơn về hệ thống nữa vì mình thích logic.',
        'Sở thích của mình không nhiều. Mình thích chơi game vì nó cho mình cảm nhận được sự hồi hộp, gay cấn và đòi hỏi cả những sự tính toán. Mình còn ham tập tạ vì cơ thể khỏe mạnh mà không vận động thì phí lắm á. Mình thích những ngày mưa se lạnh, bật list nhạc yêu thích rồi làm một việc nào đó, thích cực! (nóng thì thôi, xin được bật điều hòa 🙃)',
      ],
      follow: 'Theo dõi mình để biết nhiều hơn về mình nhé...',
    },
  },
  garage: {
    en: {
      about: {
        title: 'About me',
        body: 'Frontend developer with 1.5 years of experience, heading towards Fullstack and, one day, Cloud. I love tinkering with UI: animations, visualizers, little details like this car.',
        linkLabel: 'Read more about me',
      },
      stack: { title: 'Under the hood', body: 'The tools that power this site, and most of what I build.' },
      projects: {
        title: "What I've built",
        body: "You're looking at one of them: this profile, built with Next.js and Three.js. The rest live on my GitHub.",
        linkLabel: 'See my GitHub',
      },
    },
    vi: {
      about: {
        title: 'Về mình',
        body: 'Frontend developer với 1.5 năm kinh nghiệm, đang hướng tới Fullstack và xa hơn là Cloud. Mình thích mày mò giao diện: animation, visualizer, và những chi tiết nho nhỏ như chiếc xe này.',
        linkLabel: 'Đọc thêm về mình',
      },
      stack: {
        title: 'Dưới nắp capo',
        body: 'Những công cụ làm nên trang này, và phần lớn những gì mình xây dựng.',
      },
      projects: {
        title: 'Những gì mình đã làm',
        body: 'Bạn đang xem một trong số đó: trang profile này, làm bằng Next.js và Three.js. Những dự án khác nằm trên GitHub của mình.',
        linkLabel: 'Xem GitHub của mình',
      },
    },
  },
  profile: {
    shared: {
      socials: [
        { id: 'facebook', url: 'https://www.facebook.com/haladie.de.kaiju/' },
        { id: 'instagram', url: 'https://www.instagram.com/__haladie/' },
        { id: 'x', url: 'https://x.com/Haladie_dK' },
        { id: 'linkedin', url: 'https://www.linkedin.com/in/doanh-nguyen-028665216/' },
      ],
      githubUrl: 'https://github.com/GodV759',
      stack: ['React', 'Next.js', 'TypeScript', 'Tailwind CSS', 'Framer Motion', 'Three.js'],
      avatarMediaId: null,
    },
  },
} satisfies {
  home: Record<'en' | 'vi', ContentOf<'home'>>;
  about: Record<'en' | 'vi', ContentOf<'about'>>;
  garage: Record<'en' | 'vi', ContentOf<'garage'>>;
  profile: { shared: ContentOf<'profile'> };
} & Record<ContentKey, Record<string, unknown>>;
