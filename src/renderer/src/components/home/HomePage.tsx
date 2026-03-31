import ShinyText from '../ui/ShinyText/ShinyText';
import ChatInput from './ChatInput';
import './home.css';

export default function HomePage() {
  const handleSubmit = (text: string) => {
    console.log('Submit:', text);
  };

  return (
    <div className="home-page">
      <div className="home-hero">
        <div className="home-brand">
          <ShinyText
            text="DOIY"
            className="home-brand-text"
            color="#a0aab2"
            shineColor="#29343a"
            speed={3}
            spread={130}
            yoyo={true}
            delay={0.6}
          />
          <span className="home-brand-subtitle">your personal AI workbench</span>
        </div>

        <ChatInput onSubmit={handleSubmit} />
      </div>
    </div>
  );
}
